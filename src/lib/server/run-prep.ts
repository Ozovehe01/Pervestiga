// Server-side only: what every server run checks before it starts, shared by /api/run (the run
// waits in the request) and /api/runs (background runs): who is asking, the cell's directives, CPU
// or GPU (compute.ts), the daily GPU runs (GPU_RUNS, counted by run_take), and the caller's own
// dataset keys. Every account gets server runs and GPUs; only runs that get a GPU are counted.
import { hfRunToken } from "./hf-grant";
import { appOrigin } from "./huggingface";
import { NextResponse } from "next/server";
import { z } from "zod";
import { GPU_RUNS } from "@/config/app";
import { chooseCompute, computeNote } from "@/lib/run/compute";
import { BACKGROUND_DEFAULT_SEC, datasetEnv, DirectiveError, gpuUnits, LAB_DIR, LIMITS, parseDirectives, runsOnServer, SYNC_MAX_TIMEOUT_SEC, type Directives, type ServerLanguageId } from "@/lib/run/server-languages";
import { waitText } from "@/lib/ui/user-message";
import { DATA_BUCKET, datasetsIn, savesIn } from "@/lib/run/datasets-match";
import { apiError, jsonError, readBody, requireSession, type Session } from "./session";
import { onPypi } from "@/lib/server/pypi-exists";
import { AGENT_OWN_ASK, ownMachine, ownNotice, ownRefusal, type OwnMachine } from "@/lib/server/own-account";
import { noteOf, runBudget } from "@/lib/server/contract";
import { RUN_MAX_MINUTES } from "@/lib/ai/contract";

const runBody = z.object({
  language: z.string().refine(runsOnServer, "This language doesn't run on the server"),
  code: z.string().min(1, "Nothing to run").max(LIMITS.maxCodeChars, "Code is too long"),
  /** Background runs: the cell, so a page opened later finds its run. The apps send null for a cell that is only on the device. */
  cellId: z.string().uuid().nullish().transform((v) => v ?? undefined),
  /** Set when the Assistant started the run: gpuOk says whether the user agreed to GPU use for its request. */
  agent: z.object({ gpuOk: z.boolean() }).nullish(),
  /** The most, in US dollars, the user agreed to pay for a run on their own account (own-account.ts). */
  spendOk: z.number().nonnegative().finite().nullish(),
});

/** Said to the Assistant (and shown on the cell) when it would use a GPU the user didn't agree to: nothing ran, nothing was counted. */
export const AGENT_GPU_ASK =
  "Not run: this would use a GPU, and the user hasn't agreed to GPU use for this request. Ask them first (call finish and say why it needs a GPU), or run it on the CPU: # gpu: none at the top of a cell, or no gpu in front of a command.";

interface PreparedRun {
  session: Session;
  language: ServerLanguageId;
  code: string;
  cellId?: string;
  directives: Directives;
  /** Where it runs, when chosen automatically (shown before the output); "" otherwise. */
  notice: string;
  /** Set when it runs on the user's own Hugging Face account: the machine and its price. */
  own?: OwnMachine;
  spendOk: number;
}

/**
 * Reads and checks a run request. `waits`: the run waits in the request (so at most
 * SYNC_MAX_TIMEOUT_SEC). Doesn't count a GPU run yet: takeGpuRun does, once nothing else refuses it.
 */
export async function prepareRun(request: Request, waits: boolean): Promise<PreparedRun | NextResponse> {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const input = await readBody(request, (v) => runBody.safeParse(v));
  if (input instanceof NextResponse) return input;
  if (!runsOnServer(input.language)) return jsonError(400, "This language doesn't run on the server");

  let directives: Directives;
  try {
    directives = parseDirectives(input.language, input.code);
  } catch (e) {
    if (e instanceof DirectiveError) return jsonError(400, e.message);
    throw e;
  }
  // On their own account: the user's money, so never a run they didn't start themselves.
  if (directives.own) {
    if (input.agent) return jsonError(409, AGENT_OWN_ASK);
    if (waits) return jsonError(400, "This app can’t run on your Hugging Face account. Update it, or remove the # where: huggingface line.");
  }
  // No `# timeout:` line: the most a run may take (users shouldn't need to know the directive; like
  // Colab, a cell runs until it's done, and Stop is always there): an hour for a background run, the
  // waiting maximum for a run that waits.
  if (!directives.timeoutSet) directives = { ...directives, timeoutSec: defaultTimeoutSec(waits) };
  // Imports PyPI doesn't have are the code's own modules (a helper in /lab): not installed.
  if (directives.auto.length) directives = { ...directives, auto: (await onPypi(directives.auto)).keep };
  if (waits && directives.timeoutSec > SYNC_MAX_TIMEOUT_SEC) {
    return jsonError(400, `This run waits for its result, so it can be up to ${SYNC_MAX_TIMEOUT_SEC} s. Lower # timeout: to ${SYNC_MAX_TIMEOUT_SEC} or less.`);
  }
  // No `# gpu:` line: CPU or GPU from the code (compute.ts), and the run says which and why.
  let notice = "";
  if (directives.gpuChoice === "auto") {
    const choice = chooseCompute(input.language, input.code);
    directives = { ...directives, gpu: choice.gpu };
    notice = computeNote(choice);
  }
  const spendOk = input.spendOk ?? 0;
  if (directives.own) {
    const refused = ownRefusal(input.code, directives);
    if (refused) return jsonError(400, refused);
    const own = await ownMachine(directives.gpu);
    if ("problem" in own) return jsonError(503, own.problem);
    return { session, language: input.language, code: input.code, cellId: input.cellId, directives, notice: ownNotice(own), own, spendOk };
  }
  // Runs the Assistant starts are held to the plan the user approved (lib/ai/contract.ts): its GPU
  // budget and its longest run, checked here, on the server, before every run.
  if (input.agent) {
    const held = await agentRunLimits(session, input.cellId, directives, input.agent.gpuOk);
    if (held instanceof NextResponse) return held;
    directives = held.directives;
    if (held.notice) notice = [notice, held.notice].filter(Boolean).join(" ");
  }
  // What a GPU run cost, said with its result as it was before it ran (run-plan.ts).
  if (directives.gpu) {
    const units = gpuUnits(directives.timeoutSec);
    const said = notice || `[Pervestiga] Ran on a ${directives.gpu} GPU.\n`;
    notice = `${said.endsWith("\n") ? said : `${said}\n`}[Pervestiga] Usage: ${units} GPU run${units === 1 ? "" : "s"}.\n`;
  }
  return { session, language: input.language, code: input.code, cellId: input.cellId, directives, notice, spendOk };
}

/**
 * A run the Assistant starts: no longer than the approved plan's longest run (RUN_MAX_MINUTES without
 * a plan), and a GPU only while the plan's GPU budget lasts (capped at what's left). Without a plan
 * (older apps, a cell outside a note), the GPU needs the user's OK for the request (gpuOk), as before.
 */
export async function agentRunLimits(session: Session, cellId: string | undefined, d: Directives, gpuOk: boolean): Promise<{ directives: Directives; notice: string } | NextResponse> {
  const b = cellId ? await runBudget(session, cellId) : null;
  let capSec = (b?.proposal.run_max_minutes ?? RUN_MAX_MINUTES) * 60;
  if (d.gpu) {
    if (!b && !gpuOk) return jsonError(409, AGENT_GPU_ASK);
    if (b) {
      const left = b.proposal.gpu_minutes - b.used;
      if (left < GPU_MIN_LEFT) return jsonError(409, budgetUsed(b.proposal.gpu_minutes, b.used));
      capSec = Math.min(capSec, Math.floor(left * 60 + 1e-6));
    }
  }
  if (d.timeoutSec <= capSec) return { directives: d, notice: "" };
  return { directives: { ...d, timeoutSec: capSec }, notice: `[Pervestiga] Time limit: ${Math.round(capSec / 60)} min, per the approved plan${d.gpu && b ? " and remaining GPU budget" : ""}.` };
}

/** Less GPU time left than this: no new GPU run (it couldn't do anything useful). */
export const GPU_MIN_LEFT = 2;

/** Said to the Assistant (and on the cell) when the plan's GPU budget is used up: nothing ran. */
export const budgetUsed = (total: number, used: number) =>
  `Not run: the GPU budget of the approved plan is used (${Math.round(used)} of ${total} min). Don't start more GPU runs. Finish with what you have, or call finish and propose the extra GPU time and what it's for, ending with a Budget line, so the user can decide.`;

/** A run's time limit when the cell doesn't set one. */
function defaultTimeoutSec(waits: boolean): number {
  return waits ? SYNC_MAX_TIMEOUT_SEC : BACKGROUND_DEFAULT_SEC;
}

/**
 * A run that gets a GPU counts against the account's GPU runs for the day (GPU_RUNS.perDay in a
 * rolling 24 hours, run_take): refused with the wait once they're used, else null after counting it.
 * CPU runs aren't counted. Fails closed.
 */
export async function takeGpuRun(session: Session, d: Directives): Promise<NextResponse | null> {
  if (!d.gpu) return null;
  // A long run counts one GPU run for each hour it may take, all at once.
  const units = gpuUnits(d.timeoutSec);
  const { data: wait, error } = await Promise.resolve(session.db.rpc("run_take", { per_day: GPU_RUNS.perDay, units })).catch((e: unknown) => ({ data: null, error: e }));
  if (error || typeof wait !== "number" || !Number.isFinite(wait)) {
    console.error("run_take failed", error ?? `unexpected answer: ${JSON.stringify(wait)}`);
    return apiError("server", 503, "run_server");
  }
  if (wait > 0 && units > 1) return jsonError(429, `This run may take up to ${units} hours on a GPU, which counts as ${units} of your ${GPU_RUNS.perDay} GPU runs a day, and there aren’t that many left today. Enough free up in ${waitText(wait)}. Or lower # timeout: (each hour counts one), or add # gpu: none to run it on the CPU.`, wait);
  if (wait > 0) return jsonError(429, `You’ve used today’s ${GPU_RUNS.perDay} GPU runs. More in ${waitText(wait)}. To run it now on the CPU, add # gpu: none at the top of the cell: its GPU calls (PyTorch, CuPy) move to the CPU, slower.`, wait);
  return null;
}

/**
 * Gives a GPU run back when the server couldn't run it (the sandbox didn't start, the provider
 * failed): the user's code never executed, so it isn't a run. Needs the server's RUN_REFUND_KEY
 * (run_refund checks it, so a user can't refund themselves); without it, or if the refund fails,
 * nothing changes. Never throws.
 */
export async function refundGpuRun(session: Session, d: { gpu: string | null }): Promise<void> {
  const key = process.env.RUN_REFUND_KEY;
  if (!d.gpu || !key) return;
  const r = await Promise.resolve(session.db.rpc("run_refund", { key })).catch((e: unknown) => ({ data: null, error: e }));
  if (r.error) console.error("run_refund failed", r.error);
}

/**
 * The run's environment: the caller's own Hugging Face token (renewed first when it expires soon),
 * PV_DATA, the Data library files the code names (datasetsIn) with an hour's download address
 * each, which pv_capture.py fetches into the run's folder before the code starts, and PV_SAVE, the
 * upload slots for files the code saves to the library (saveSlots). PV_ENV: where the note's own packages
 * are kept, the terminal's and its cells' (pv_machine.py lasting()).
 */
export async function runEnv(session: Session, request: Request, code = "", cellId?: string): Promise<Record<string, string>> {
  const env = datasetEnv({ hf_token: await hfRunToken(session, appOrigin(request)) });
  const files = await libraryFiles(session, code);
  const slots = await saveSlots(session, code);
  const note = cellId ? await noteOf(session, cellId) : null;
  return { ...env, ...(files.length ? { PV_DATA: JSON.stringify(files) } : {}), ...(note ? { PV_ENV: `${LAB_DIR}/env/${note}` } : {}), ...(/\bsave_data\(/.test(code) ? { PV_SAVE: JSON.stringify(slots) } : {}) };
}

/**
 * Upload addresses (valid 2 hours, replacing a file of the same name) for the names the code passes
 * to save_data(...) (savesIn), so a server cell can put a file it made or downloaded into the caller's
 * Data library: pv_capture uploads to them. The bucket's own rules still apply (50 MB a file, the
 * account's quota). [] when there are none or signing fails (save_data then says so).
 */
export async function saveSlots(session: Session, code: string): Promise<{ name: string; url: string }[]> {
  const storage = session.db.storage;
  const names = code ? savesIn(code) : [];
  if (!storage || !names.length) return [];
  const bucket = storage.from(DATA_BUCKET);
  const out: { name: string; url: string }[] = [];
  for (const name of names) {
    try {
      const { data } = await bucket.createSignedUploadUrl(`${session.userId}/${name}`, { upsert: true });
      if (data?.signedUrl) out.push({ name, url: data.signedUrl });
    } catch (e) {
      console.error("data save slot failed", e);
    }
  }
  return out;
}

/** The caller's datasets that this code names, signed for download; [] when none (or storage fails: the run goes ahead and its open() says the file is missing). */
export async function libraryFiles(session: Session, code: string): Promise<{ name: string; url: string }[]> {
  const storage = session.db.storage;
  if (!storage || !code) return [];
  try {
    const bucket = storage.from(DATA_BUCKET);
    const { data } = await bucket.list(session.userId, { limit: 1000 });
    const names = datasetsIn(code, (data ?? []).map((f) => f.name).filter(Boolean));
    if (!names.length) return [];
    const signed = await bucket.createSignedUrls(names.map((n) => `${session.userId}/${n}`), 3600);
    return (signed.data ?? []).filter((r) => r.signedUrl && r.path).map((r) => ({ name: r.path!.slice(session.userId.length + 1), url: r.signedUrl as string }));
  } catch (e) {
    console.error("data library sign failed", e);
    return [];
  }
}
