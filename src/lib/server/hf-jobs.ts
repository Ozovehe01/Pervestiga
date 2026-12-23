// Server-side only: runs on the user's own Hugging Face account, as Hugging Face Jobs (the only file
// that talks to that service; reached through sandbox.ts, as Modal is). A job is a machine that runs
// one command and ends: it gets the run's files packed in one secret, installs what the code uses
// (pv_own.py), runs it and sends the result back (pv_job.py). Hugging Face stops it at its time limit,
// so what a run can cost is bounded there, whatever happens here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { buildCommand, SERVER_OUTPUT_BYTES, sourceFiles, WORKDIR, type Directives } from "../run/server-languages";
import { FriendlyError } from "../ui/user-message";
import { OWN_SETUP_SEC, ownPackages, type OwnMachine } from "./own-account";

const API = "https://huggingface.co/api/jobs";
/** Python on Debian with git and a compiler, which some packages need. */
const IMAGE = "python:3.12";
/** A command's environment can hold this much in one value. */
const MAX_BUNDLE = 120_000;
const MARK = "PV-STATUS ";

/** Who a run is for: a token that may start jobs, and the account it is billed to. */
export interface OwnAccess {
  token: string;
  user: string;
}

const files: Record<string, string> = {};
const own = (path: string) => (files[path] ??= readFileSync(join(process.cwd(), path), "utf8"));

/** Unpacks the run's files and starts pv_own.py; the secret doesn't stay in the code's environment. */
const LOADER = `import base64,gzip,json,os,sys
os.makedirs(${JSON.stringify(WORKDIR)},exist_ok=True)
for name,text in json.loads(gzip.decompress(base64.b64decode(os.environ.pop("PV_BUNDLE")))).items():
    with open(os.path.join(${JSON.stringify(WORKDIR)},name),"w",encoding="utf-8") as f: f.write(text)
os.chdir(${JSON.stringify(WORKDIR)})
os.execv(sys.executable,[sys.executable,"-u","pv_own.py"])`;

/** A run's id as the database keeps it: hf:<account>/<job>. */
const REF = /^hf:([\w.-]{1,64})\/([\w-]{1,64})$/;
export const isOwnRun = (id: string) => REF.test(id);
const urlOf = (ref: string) => {
  const m = REF.exec(ref);
  return m ? `${API}/${encodeURIComponent(m[1]!)}/${encodeURIComponent(m[2]!)}` : null;
};

const plain = (v: unknown, max = 300) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");

function call(url: string, token: string, init: RequestInit = {}, ms = 20_000): Promise<Response> {
  return fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) }, signal: AbortSignal.timeout(ms) });
}

/** The request that starts a run's job. */
export function jobRequest(code: string, d: Directives, machine: OwnMachine, env: Record<string, string>, job: { callback: string; token: string }) {
  const bundle = gzipSync(
    JSON.stringify({
      ...sourceFiles("python", code, own("public/workers/pv_capture.py")),
      "pv_get.sh": own("src/lib/server/pv_get.sh"),
      "pv_job.py": own("src/lib/server/pv_job.py"),
      "pv_own.py": own("src/lib/server/pv_own.py"),
      ".job.json": JSON.stringify({ command: buildCommand("python", d), callback: job.callback, token: job.token, watch: d.watch, log: true, packages: ownPackages(code, d) }),
    }),
    { level: 9 },
  ).toString("base64");
  if (bundle.length > MAX_BUNDLE) throw new FriendlyError("This cell is too long to run on your Hugging Face account. Run it on Pervestiga’s server, or split it.");
  return {
    dockerImage: IMAGE,
    command: ["python3", "-c", LOADER],
    arguments: [],
    environment: { PV_MAX_TOTAL_BYTES: String(SERVER_OUTPUT_BYTES) },
    // The run's own secret, the user's Hugging Face token and the links to their files: never in the job's page.
    secrets: { ...env, PV_BUNDLE: bundle },
    flavor: machine.flavor,
    timeoutSeconds: d.timeoutSec + OWN_SETUP_SEC,
  };
}

/** Starts a run's job; its id for the database. Throws FriendlyError with Hugging Face's reason when it refuses. */
export async function startJob(access: OwnAccess, code: string, d: Directives, machine: OwnMachine, env: Record<string, string>, job: { callback: string; token: string }): Promise<string> {
  const res = await call(`${API}/${encodeURIComponent(access.user)}`, access.token, { method: "POST", body: JSON.stringify(jobRequest(code, d, machine, env, job)) }, 60_000);
  const body = (await res.json().catch(() => null)) as { id?: unknown; error?: unknown; message?: unknown } | null;
  if (!res.ok) {
    const why = plain(body?.error) || plain(body?.message);
    console.error("hf job refused", res.status, why);
    if (res.status === 401) throw new FriendlyError("Hugging Face no longer accepts Pervestiga’s permission to run there. Allow it again under Where it runs in the cell’s menu.");
    if (res.status === 402) throw new FriendlyError(`Hugging Face didn’t start it: your account needs credit there${why ? ` (${why})` : ""}. Add some at huggingface.co/settings/billing.`);
    throw new FriendlyError(`Hugging Face didn’t start it${why ? `: ${why}` : ` (${res.status}). Try again in a minute.`}`);
  }
  const ref = `hf:${access.user}/${typeof body?.id === "string" ? body.id : ""}`;
  if (!isOwnRun(ref)) throw new Error("hf job answer has no id");
  return ref;
}

const ENDED = new Set(["COMPLETED", "CANCELED", "CANCELLED", "ERROR", "DELETED"]);

/**
 * Whether a run's job is over, and why in words. A job that can't be asked about just now counts as
 * going (the page asks again); one Pervestiga may no longer see counts as over.
 */
export async function jobEnded(ref: string, access: OwnAccess | null): Promise<string | null> {
  const url = urlOf(ref);
  if (!url) return "This run can’t be found on Hugging Face.";
  if (!access) return "Pervestiga’s permission to run on your Hugging Face account was removed, so it can’t follow this run. If it is still going, stop it at huggingface.co/settings/jobs.";
  const res = await call(url, access.token, {}, 8_000).catch(() => null);
  if (res?.status === 404) return "This run is no longer on your Hugging Face account.";
  if (!res?.ok) return null;
  const status = ((await res.json().catch(() => null)) as { status?: { stage?: unknown; message?: unknown } } | null)?.status;
  const stage = plain(status?.stage).toUpperCase();
  if (!ENDED.has(stage)) return null;
  const why = plain(status?.message);
  if (stage === "CANCELED" || stage === "CANCELLED" || stage === "DELETED") return "This run was stopped on Hugging Face.";
  return `The run ended on Hugging Face without sending its result${why ? `: ${why}` : ". It may have run out of time or memory"}.`;
}

/** What the run is doing now: the latest status its job printed (pv_job.py LogStatus), or null. */
export async function jobLive(ref: string, access: OwnAccess | null, withinMs = 4_000): Promise<unknown | null> {
  const url = urlOf(ref);
  if (!url || !access) return null;
  const stop = new AbortController();
  let latest: unknown | null = null;
  let timer = setTimeout(() => stop.abort(), withinMs);
  const deadline = Date.now() + withinMs;
  try {
    const res = await fetch(`${url}/logs?tail=5`, { headers: { authorization: `Bearer ${access.token}` }, signal: stop.signal });
    if (!res.ok || !res.body) return null;
    const text = new TextDecoder();
    let rest = "";
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + text.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop()!;
      for (const l of lines) {
        if (!l.startsWith("data:")) continue;
        try {
          const said = (JSON.parse(l.slice(5)) as { data?: unknown }).data;
          if (typeof said === "string" && said.startsWith(MARK)) latest = JSON.parse(said.slice(MARK.length));
        } catch {
          /* a line that isn't ours, or cut short */
        }
      }
      // The log stays open after what is there has been sent: a short silence means that was all.
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), Math.max(0, Math.min(600, deadline - Date.now())));
    }
  } catch {
    /* ended by the silence, or it couldn't be read: whatever was read counts */
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
  return latest;
}

/** Stops a run's job. False when it couldn't be asked to (the job then ends at its time limit). */
export async function stopJob(ref: string, access: OwnAccess | null): Promise<boolean> {
  const url = urlOf(ref);
  if (!url || !access) return false;
  for (let i = 0; i < 3; i++) {
    const res = await call(`${url}/cancel`, access.token, { method: "POST" }, 10_000).catch(() => null);
    if (res?.ok || res?.status === 404) return true;
    if (res && res.status < 500 && res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 500 * (i + 1)));
  }
  console.error("hf job not stopped");
  return false;
}
