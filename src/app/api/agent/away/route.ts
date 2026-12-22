// POST /api/agent/away — the page is leaving with the Assistant at work: the server takes the request
// over from its last kept step (assistant_jobs) and goes on (lib/server/agent-away.ts), answering at
// once. `holder` is who had it: only they can hand it over, and only once. The server passes it on
// to itself the same way when a function's time is up.
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { AWAY, jobState } from "@/lib/ai/agent-job";
import { driveAway } from "@/lib/server/agent-away";
import { appOrigin } from "@/lib/server/background-runs";
import { tokenExpiry } from "@/lib/server/bearer";
import { accessToken, actingAs, apiError, jsonError, readBody, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 300;

const body = z.object({ noteId: z.uuid(), holder: z.uuid() });

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const input = await readBody(request, (v) => body.safeParse(v));
  if (input instanceof NextResponse) return input;
  const token = await accessToken(request);
  const expiresAt = token ? tokenExpiry(token) : null;
  if (!token || !expiresAt) return apiError("session", 401);
  const db = actingAs(token);
  const { count, error } = await db.from("assistant_jobs").select("note_id", { count: "exact", head: true }).eq("driver", "server").neq("status", "paused").gt("lease", new Date().toISOString()).neq("note_id", input.noteId);
  if (error) return apiError("server", 503, "agent");
  if ((count ?? 0) >= AWAY.atOnce) return jsonError(429, `The Assistant is already working on ${AWAY.atOnce} other notes you left. This one goes on when you open it again.`);

  // The claim: the holder changes in the same update that checks it, so only one can have it.
  const holder = crypto.randomUUID();
  const claimed = await db
    .from("assistant_jobs")
    .update({ holder, driver: "server", lease: new Date(Date.now() + AWAY.leaseMs).toISOString() })
    .match({ note_id: input.noteId, holder: input.holder })
    .neq("status", "paused")
    .select("state")
    .maybeSingle();
  if (claimed.error) return apiError("server", 503, "agent");
  const state = jobState(claimed.data?.state);
  if (!state) return jsonError(409, "Nothing to go on with here.");

  const origin = appOrigin(request);
  const call: Parameters<typeof driveAway>[0]["call"] = (path, init = {}) =>
    fetch(`${origin}${path}`, {
      method: init.method ?? "GET",
      body: init.body,
      signal: init.signal,
      cache: "no-store",
      headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}), ...(init.model ? { "x-pervestiga-model": init.model } : {}) },
    });
  const passOn = async (from: string) => {
    for (let i = 0; i < 3; i++) {
      const res = await call("/api/agent/away", { method: "POST", body: JSON.stringify({ noteId: input.noteId, holder: from }) }).catch(() => null);
      if (res?.ok) return true;
      if (res && res.status < 500) return res.status === 409; // someone else has it: it isn't this one's any more
      await new Promise((r) => setTimeout(r, 1_000 * (i + 1)));
    }
    return false;
  };
  after(async () => {
    const t0 = Date.now();
    const end = await driveAway({ db, userId: session.userId, call, passOn, expiresAt }, input.noteId, holder, state).catch((e: unknown) => (console.error("assistant away failed", e), "failed"));
    console.info("assistant away", end, `${Math.round((Date.now() - t0) / 1000)}s`, `pass ${state.passes ?? 0}`);
  });
  return NextResponse.json({ ok: true }, { status: 202 });
}
