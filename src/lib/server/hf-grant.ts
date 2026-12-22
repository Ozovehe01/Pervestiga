// Server-side only: the user's Hugging Face connection as stored (data_tokens.hf_token, sealed).
// It holds either a token they pasted ("hf_…") or a grant from "Connect Hugging Face" (an access
// token that expires, its refresh token, and their username). Server runs get the access token as
// HF_TOKEN, renewed first when it's close to expiring. Next to it, only if the user allowed it, a second
// grant that may start runs on their own account; it never leaves this server.
import { type HfGrant, needsRefresh, readHfGrant, readHfJobs, refreshHfGrant } from "./huggingface";
import { open, seal } from "./secret-box";
import type { Session } from "./session";

/** The database keeps sealed values up to this length (data_tokens_sealed_sizes). */
const MAX_SEALED = 16_000;

/** What is stored: the connection, and apart from it the permission to start runs on their account. */
interface Stored {
  main: HfGrant | null;
  jobs: HfGrant | null;
  /** The database didn't answer: what is stored isn't known, so it mustn't be written over. */
  unread?: true;
}

async function readStored(session: Session): Promise<Stored> {
  const tokens = await Promise.resolve(session.db.rpc("data_tokens")).catch((e: unknown) => ({ data: null, error: e }));
  if (tokens.error) {
    console.error("data_tokens failed", tokens.error);
    return { main: null, jobs: null, unread: true };
  }
  const raw = (tokens.data && typeof tokens.data === "object" ? tokens.data : {}) as Record<string, unknown>;
  const plain = open(typeof raw.hf_token === "string" && raw.hf_token !== "" ? raw.hf_token : null);
  return { main: readHfGrant(plain), jobs: readHfJobs(plain) };
}

/** Seals and saves both ("" when neither is left). False when it couldn't be saved. */
async function writeStored(session: Session, { main, jobs }: Stored): Promise<boolean> {
  const sealed = main || jobs ? seal(JSON.stringify({ ...main, ...(jobs ? { j: jobs } : {}) })) : "";
  if (sealed.length > MAX_SEALED) {
    console.error("hf grant too long to store", sealed.length);
    return false;
  }
  const { error } = await session.db.rpc("set_data_tokens", { hf_token: sealed });
  if (error) console.error("set_data_tokens failed", error);
  return !error;
}

/** Saves a connection, keeping the permission for runs on their account if it fits next to it. */
export async function saveHfGrant(session: Session, grant: HfGrant): Promise<boolean> {
  const { jobs } = await readStored(session);
  return (jobs !== null && (await writeStored(session, { main: grant, jobs }))) || writeStored(session, { main: grant, jobs: null });
}

/** Saves the permission to start runs on their account (`jobs`), or forgets it (null); the connection stays as it is. */
export async function saveHfJobs(session: Session, jobs: HfGrant | null): Promise<boolean> {
  const s = await readStored(session);
  return !s.unread && writeStored(session, { main: s.main, jobs });
}

/** Whether the user has let Pervestiga start runs on their own account. */
export const hfJobsAllowed = async (session: Session): Promise<boolean> => usable((await readStored(session)).jobs);
const usable = (j: HfGrant | null) => Boolean(j?.u && (j.r || !j.e || j.e > Date.now()));

/** The token and account name to start and follow runs there with, renewed first when it is about to expire; null without permission. */
export async function hfJobsAccess(session: Session, origin: string): Promise<{ token: string; user: string } | null> {
  const { jobs } = await readStored(session);
  if (!jobs?.u) return null;
  const going = jobs.e && jobs.e <= Date.now() ? null : { token: jobs.a, user: jobs.u };
  if (!needsRefresh(jobs, Date.now(), 5 * 60_000)) return going;
  const fresh = await refreshHfGrant(origin, jobs);
  if (!fresh) return going;
  await saveHfJobs(session, fresh);
  return { token: fresh.a, user: jobs.u };
}

/** Asks Hugging Face whether a token still works: "ok", "refused" (it says no: removed or revoked), or "unknown" (it couldn't be asked). */
async function hfTokenWorks(access: string): Promise<"ok" | "refused" | "unknown"> {
  const res = await fetch("https://huggingface.co/api/whoami-v2", { headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (!res) return "unknown";
  if (res.status === 401) return "refused";
  return res.ok ? "ok" : "unknown";
}

/**
 * How the user's Hugging Face connection looks in Settings; never the token. Hugging Face is asked
 * whether it still works (renewed first when it has expired), so access removed on huggingface.co
 * shows here: the connection is forgotten and `removed` says why. If Hugging Face can't be reached,
 * the connection is shown as it is stored. `jobs`: whether it may start runs on their account, asked
 * about the same way.
 */
export async function hfStatus(session: Session, origin: string): Promise<{ connected: boolean; username: string | null; connectedBy: "signin" | "token" | null; removed: boolean; jobs: string | null }> {
  let { main: g, jobs } = await readStored(session);
  if (g?.e && g.e <= Date.now() && g.r) {
    const fresh = await refreshHfGrant(origin, g);
    if (fresh && (await saveHfGrant(session, fresh))) g = fresh;
  }
  const checked = jobs && !(jobs.e && jobs.e <= Date.now()) ? jobs.a : null; // an expired one is renewed when a run needs it
  const [main, own] = await Promise.all([g ? hfTokenWorks(g.a) : null, checked ? hfTokenWorks(checked) : null]);
  const removed = main === "refused";
  if (removed) g = null;
  if (own === "refused" || !usable(jobs)) jobs = null;
  // What Hugging Face refused is forgotten.
  if ((removed || own === "refused") && !(await writeStored(session, { main: g, jobs }))) console.error("forgetting a refused Hugging Face connection failed");
  const connectedBy = !g ? null : g.a.startsWith("hf_") && !g.r && !g.e ? "token" : "signin";
  return { connected: g !== null, username: g?.u ?? null, connectedBy, removed, jobs: jobs?.u ?? null };
}

/** The token a server run gets as HF_TOKEN, renewed first when it expires soon; undefined when none is usable. */
export async function hfRunToken(session: Session, origin: string): Promise<string | undefined> {
  const { main: g } = await readStored(session);
  if (!g) return undefined;
  if (!needsRefresh(g)) return g.e && g.e <= Date.now() ? undefined : g.a;
  const fresh = await refreshHfGrant(origin, g);
  if (!fresh) return g.e && g.e > Date.now() ? g.a : undefined;
  await saveHfGrant(session, fresh);
  return fresh.a;
}
