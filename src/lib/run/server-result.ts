// What the server's answers about runs mean, apart from who asks: the page (server-client.ts) and the
// Assistant's driver on the server (lib/server/agent-away.ts) read them the same way. Pure.
import type { LiveRun } from "./live";
import type { ServerRunResponse } from "./server-languages";
import type { CapturedOutputs, Manifest } from "./outputs";
import type { RunResult, Stream } from "./types";
import { FriendlyError } from "../ui/user-message";

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The server's inline outputs as the browser runner gives them (validated again before upload). */
export function serverOutputs(o: ServerRunResponse["outputs"]): CapturedOutputs | null {
  if (!o) return null;
  const files = Object.fromEntries(Object.entries(o.files).map(([k, v]) => [k, fromBase64(v)]));
  const manifest = o.manifest as Manifest;
  return manifest.items?.length ? { manifest, files } : null;
}

/** A route's answer: its JSON, or the error it stands for (thrown). */
export async function answer<T>(url: string, res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: unknown; code?: unknown; retryAfter?: unknown; offer?: unknown; amount?: unknown };
  if (!res.ok) {
    // The route's own text ("notice") shows as is; any other answer is classified by its code and status.
    // `offer` tells the screen what it can suggest: "hf" (Connect Hugging Face), "spend" (a yes to at most `amount` dollars).
    if (data.code === "notice" && typeof data.error === "string") throw Object.assign(new FriendlyError(data.error), typeof data.offer === "string" ? { offer: data.offer, ...(typeof data.amount === "number" ? { amount: data.amount } : {}) } : {});
    const retryAfter = typeof data.retryAfter === "number" ? data.retryAfter : Number(res.headers.get("retry-after")) || undefined;
    throw Object.assign(new Error(`${url} answered ${res.status}`), { status: res.status, code: typeof data.code === "string" ? data.code : undefined, retryAfter });
  }
  return data;
}

export function toRunResult(r: ServerRunResponse): { chunks: { stream: Stream; text: string }[]; result: RunResult } {
  const failed = r.outcome !== "ok";
  const chunks = [
    { stream: "stderr" as const, text: r.notice ?? "" },
    { stream: "stdout" as const, text: r.stdout },
    ...(failed ? [] : [{ stream: "stderr" as const, text: r.stderr }]),
  ].filter((c) => c.text);
  const errorText = r.outcome === "timeout" ? r.stderr : r.stderr || `Exited with code ${r.exitCode}`;
  const outputs = serverOutputs(r.outputs);
  // Logged values come with the manifest, which arrives even when the run drew nothing.
  const logged = (r.outputs?.manifest as Manifest | undefined)?.logged ?? null;
  return { chunks, result: { outcome: r.outcome, error: failed ? { text: errorText, line: r.line } : null, ms: r.ms, ...(outputs ? { outputs } : {}), ...(logged ? { logged } : {}) } };
}

/** A background run as GET /api/runs/[id] answers (src/lib/server/background-runs.ts RunState). */
export interface BackgroundRun {
  id: string;
  status: "running" | "done" | "stopped" | "failed";
  startedAt: string;
  limitSec: number;
  notice?: string;
  result?: ServerRunResponse | null;
  error?: string;
  /** Which code it is a run of (read from the database only). */
  codeHash?: string;
  /** While running: the phase, the seconds the code has run, its latest output line, what it has logged, its GPU's use. */
  live?: LiveRun;
}

/** The line a finished background run adds about its time: how long the server took to be ready, and the code. */
export function timingNote(totalMs: number, codeMs: number): string {
  const wait = Math.max(0, totalMs - codeMs);
  const secs = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : elapsedText(ms));
  return wait >= 5_000 ? `[Pervestiga] Server ready in ${secs(wait)}; your code ran for ${secs(codeMs)}.\n` : "";
}

/** m:ss or h:mm:ss. */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** How long to wait before asking again: often at first, then less (a long run doesn't need it). */
export function pollDelay(elapsedMs: number): number {
  return elapsedMs < 60_000 ? 2_000 : elapsedMs < 10 * 60_000 ? 5_000 : 10_000;
}

/** What a finished background run gives the page: its RunResult (with the run's id, to clear it once saved). */
export function backgroundResult(run: BackgroundRun, onOutput: (stream: Stream, text: string) => void): RunResult {
  if (run.status === "stopped") return { outcome: "stopped", error: null, ms: Date.now() - Date.parse(run.startedAt), serverRunId: run.id };
  if (run.status === "failed" || !run.result) {
    return { outcome: "error", error: { text: run.error ?? "The server run ended without sending its result.", line: null }, ms: Date.now() - Date.parse(run.startedAt), serverRunId: run.id };
  }
  // First: where it ran (when chosen automatically) and how the time was spent.
  const timing = timingNote(Date.now() - Date.parse(run.startedAt), run.result.ms);
  const notice = `${run.notice ?? ""}${timing}`;
  const { chunks, result } = toRunResult({ ...run.result, ...(notice ? { notice } : {}) });
  for (const c of chunks) onOutput(c.stream, c.text);
  return { ...result, serverRunId: run.id };
}

/** A cell's latest server run as the database has it, when it still needs someone: going, or done with its result not saved yet. */
export const PENDING_COLUMNS = "id, status, started_at, limit_sec, notice, result, error, meta";
export function pendingRun(row: unknown): BackgroundRun | null {
  const r = row as { id: string; status: BackgroundRun["status"]; started_at: string; limit_sec: number; notice: string | null; result: ServerRunResponse | null; error: string | null; meta: { codeHash?: string } | null } | null;
  if (!r || !(r.status === "running" || (r.status === "done" && r.result))) return null;
  return {
    id: r.id,
    status: r.status,
    startedAt: r.started_at,
    limitSec: r.limit_sec,
    ...(r.notice ? { notice: r.notice } : {}),
    ...(r.result ? { result: r.result } : {}),
    ...(r.error ? { error: r.error } : {}),
    ...(r.meta?.codeHash ? { codeHash: r.meta.codeHash } : {}),
  };
}
