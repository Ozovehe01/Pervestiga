// An Assistant request that goes on after the page is left (supabase/migrations/
// 20261222010000_assistant_jobs.sql): what is kept so that the server, or the page that comes back,
// can go on from its last step. Pure.
import { AI, type AiModel } from "@/config/app";
import type { KeptRun } from "./agent-resume";
import type { AgentState } from "./agent";

/** The request as kept: what the page keeps on the device too, the AI model chosen, and how often the server passed it on. */
export type JobState = Omit<KeptRun, "v" | "savedAt" | "holder"> & { model: AiModel; passes?: number };

export type AgentJob = { noteId: string; holder: string; driver: "page" | "server"; status: "working" | "stopping" | "paused"; state: JobState; shown: AgentState | null; lease: string | null };

export const AWAY = {
  /** How long the server's word that it is still at it holds, without another. */
  leaseMs: 60_000,
  /** How often it gives it (and looks whether Stop was tapped). */
  beatMs: 4_000,
  /** Requests one user may have going on the server at a time. */
  atOnce: 3,
  /** Times one request may be passed from one server function to the next. */
  maxPasses: 60,
} as const;

/** Whether the server is at it right now (its last word still holds). */
export const atIt = (j: Pick<AgentJob, "driver" | "status" | "lease">, now = Date.now()) => j.driver === "server" && j.status !== "paused" && !!j.lease && Date.parse(j.lease) > now;

/** A kept state read back whole, or null (the row is the user's own; a damaged one is let go). */
export function jobState(raw: unknown): JobState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<JobState>;
  const c = r.checkpoint;
  const whole = typeof r.request === "string" && !!r.request && typeof r.at === "string" && Number.isFinite(Date.parse(r.at)) && Array.isArray(r.mine) && !!r.history && !!r.undo && Array.isArray(r.undo.added) && Array.isArray(r.undo.changed) && Array.isArray(r.undo.note) && !!c && Number.isInteger(c.step) && c.step >= 0 && Array.isArray(c.sent) && Array.isArray(c.shown);
  return whole ? ({ ...r, model: r.model && r.model in AI.models ? r.model : AI.defaultModel } as JobState) : null;
}
