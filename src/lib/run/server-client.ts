"use client";
// Browser side of server runs, Fix and the Assistant: call the API routes, map answers to the
// same RunResult the in-browser runners give, so RunOutput shows both alike.
import type { LiveRun } from "./live";
import { aiModel } from "@/lib/ai/model-choice";
import type { SeeReply, SeeRequest } from "../ai/seer";
import type { FixAnswer } from "../ai/fix";
import type { AgentReply, AgentRequest } from "../ai/agent";
import type { Outcome } from "../notes/outcome";
import type { ServerRunResponse } from "./server-languages";
import type { RunHandle, RunResult, Stream } from "./types";
import { userMessage } from "../ui/user-message";
import { answer, backgroundResult, elapsedText, pollDelay, toRunResult, type BackgroundRun } from "./server-result";

export { elapsedText, pollDelay, serverOutputs, timingNote, toRunResult, type BackgroundRun } from "./server-result";

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-pervestiga-model": aiModel() }, body: JSON.stringify(body), signal });
  return answer<T>(url, res);
}

/** Downloads a public https file into the caller's Data library (/api/data/fetch). Throws FriendlyError with the route's reason. */
export function fetchToLibrary(url: string, name?: string): Promise<{ name: string; size: number }> {
  return post<{ name: string; size: number }>("/api/data/fetch", { url, ...(name ? { name } : {}) });
}

/** A run the Assistant started: whether the user agreed to GPU use for its request (the server refuses a GPU run without it). */
export type AgentRun = { gpuOk: boolean };

/** Runs code on the server; output arrives in one piece when the run ends. */
export function runOnServer(language: string, code: string, onOutput: (stream: Stream, text: string) => void, onStatus: (s: string) => void, agent?: AgentRun): RunHandle {
  const abort = new AbortController();
  const started = Date.now();
  onStatus("Running…");
  const done = post<ServerRunResponse>("/api/run", { language, code, ...(agent ? { agent } : {}) }, abort.signal).then(
    (r) => {
      const { chunks, result } = toRunResult(r);
      for (const c of chunks) onOutput(c.stream, c.text);
      return result;
    },
    (e: Error): RunResult =>
      abort.signal.aborted ? { outcome: "stopped", error: null, ms: Date.now() - started } : { outcome: "error", error: { text: userMessage(e, "run_server"), line: null }, ms: Date.now() - started },
  );
  return { done, stop: () => abort.abort() };
}

/**
 * What the cell says while a background run is going, so the user knows what the wait is:
 *   "Starting server · 0:25"                       the machine is being prepared (a GPU, a first use
 *                                                  or new packages take longer); the clock is the wait
 *   "Running · 0:42 · epoch 3: loss 0.412"         the code's own time and its latest line of output
 *   "Saving results…"                              the code is done; figures and output are coming back
 */
export function runStatusText(run: Pick<BackgroundRun, "startedAt" | "live">, now: number, liveAt: number | null, reconnecting = false): string {
  if (reconnecting) return `Reconnecting · ${elapsedText(now - Date.parse(run.startedAt))}`;
  const live = run.live;
  if (!live || liveAt === null) return `Starting server · ${elapsedText(now - Date.parse(run.startedAt))}`;
  if (live.phase === "saving") return "Saving results…";
  const ran = live.elapsedSec * 1000 + (now - liveAt); // ticks on between checks
  return `Running · ${elapsedText(ran)}${live.line ? ` · ${live.line.length > 70 ? `${live.line.slice(0, 69)}…` : live.line}` : ""}`;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/**
 * Follows a background run until it ends: asks GET /api/runs/[id] (pollDelay apart), shows
 * "Running on server · 4:12", keeps asking through dropped connections. Stop asks the server to
 * stop it. `first`: the run as last known (from starting it, or from the database).
 */
export type { LiveRun };

export function followBackgroundRun(first: BackgroundRun, onOutput: (stream: Stream, text: string) => void, onStatus: (s: string) => void, onLive?: (live: LiveRun | null) => void): RunHandle {
  const abort = new AbortController();
  let stopRequested = false;
  let detached = false;
  const done = (async (): Promise<RunResult> => {
    let run = first;
    let failures = 0;
    let liveAt: number | null = first.live ? Date.now() : null; // when `run.live` was read, so the clock ticks between checks
    const show = () => onStatus(runStatusText(run, Date.now(), liveAt, failures > 0));
    const tick = setInterval(show, 1_000);
    abort.signal.addEventListener("abort", () => clearInterval(tick), { once: true });
    try {
    while (run.status === "running" && !abort.signal.aborted) {
      const elapsed = Date.now() - Date.parse(run.startedAt);
      show();
      await sleep(Math.min(pollDelay(elapsed), 1_000 + failures * 2_000), abort.signal);
      if (abort.signal.aborted) break;
      try {
        const res = await fetch(`/api/runs/${run.id}`, { signal: abort.signal, cache: "no-store" });
        if (res.status === 404) return { outcome: "error", error: { text: "This server run is no longer available. Run it again.", line: null }, ms: elapsed };
        if (!res.ok) throw new Error(`status ${res.status}`);
        const next = (await res.json()) as BackgroundRun;
        // A check that couldn't read the sandbox keeps the last known progress (no flicker back to "Starting").
        run = next.status === "running" && !next.live && run.live ? { ...next, live: run.live } : next;
        if (next.live) liveAt = Date.now();
        onLive?.(run.status === "running" ? (run.live ?? null) : null);
        failures = 0;
      } catch {
        if (abort.signal.aborted) break;
        failures = Math.min(failures + 1, 5);
      }
    }
    } finally {
      clearInterval(tick);
      onLive?.(null);
    }
    if (stopRequested) {
      const res = await fetch(`/api/runs/${run.id}`, { method: "DELETE" }).catch(() => null);
      const stopped = res?.ok ? ((await res.json()) as BackgroundRun) : { ...run, status: "stopped" as const };
      return backgroundResult(stopped, onOutput);
    }
    if (detached) return { outcome: "stopped", error: null, ms: 0, detached: true };
    return backgroundResult(run, onOutput);
  })();
  return {
    done,
    stop: () => {
      stopRequested = true;
      abort.abort();
    },
    detach: () => {
      detached = true;
      abort.abort();
    },
  };
}

/** The user's yes to what a run on their own account may cost, in dollars: kept while the cell is on the page, so the same run again doesn't ask again. */
export interface Spending {
  agreed: number;
  ask: (question: string) => Promise<boolean>;
}

/** Starts a server run in the background (POST /api/runs), then follows it. */
export function startBackgroundRun(language: string, code: string, cellId: string | undefined, onOutput: (stream: Stream, text: string) => void, onStatus: (s: string) => void, agent?: AgentRun, onLive?: (live: LiveRun | null) => void, spending?: Spending): RunHandle {
  const started = Date.now();
  let inner: RunHandle | null = null;
  let stopped = false;
  let detached = false;
  onStatus("Starting server…");
  const start = (): Promise<BackgroundRun | null> =>
    post<BackgroundRun>("/api/runs", { language, code, ...(cellId ? { cellId } : {}), ...(agent ? { agent } : {}), ...(spending?.agreed ? { spendOk: spending.agreed } : {}) }).catch(async (e: Error & { offer?: string; amount?: number }) => {
      // It would cost the user money: only on their yes, to exactly what was asked.
      if (e.offer !== "spend" || !spending || !e.amount || e.amount <= spending.agreed) throw e;
      if (stopped || !(await spending.ask(e.message))) return null;
      if (stopped) return null;
      spending.agreed = e.amount;
      onStatus("Starting server…");
      return start();
    });
  const done = start().then(
    (run): RunResult | Promise<RunResult> => {
      if (!run) return { outcome: "stopped", error: null, ms: 0, detached: true }; // a no: the cell stays as it was
      inner = followBackgroundRun(run, onOutput, onStatus, onLive);
      if (stopped) inner.stop();
      else if (detached) inner.detach?.();
      return inner.done;
    },
    (e: Error): RunResult => ({ outcome: "error", error: { text: userMessage(e, "run_server"), line: null }, ms: Date.now() - started }),
  );
  return {
    done,
    stop: () => {
      stopped = true;
      inner?.stop();
    },
    detach: () => {
      detached = true;
      inner?.detach?.();
    },
  };
}

export function requestFix(language: string, code: string, error: string, outcome: Outcome | null = null): Promise<FixAnswer> {
  return post<FixAnswer>("/api/fix", { language, code, error, outcome });
}

/** One step of the voice agent: the calls to make next (lib/ai/agent.ts). */
export function requestAgentStep(body: AgentRequest, signal?: AbortSignal): Promise<AgentReply> {
  return post<AgentReply>("/api/agent", body, signal);
}

/** The seer (lib/ai/seer.ts): what a run's pictures show. */
export function requestSee(body: SeeRequest, signal?: AbortSignal): Promise<SeeReply> {
  return post<SeeReply>("/api/see", body, signal);
}

