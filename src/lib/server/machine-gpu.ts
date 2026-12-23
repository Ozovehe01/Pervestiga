// Server-side only: a GPU for one of the user's cloud machines (machine.ts). Each hour it may have counts as
// one of the account's GPU runs for the day, taken before it starts, as a cell's are (run-prep.ts). One the
// Assistant starts is held to the plan the user approved: its GPU budget, or their yes in the request.
import { createHash, randomUUID } from "node:crypto";
import { GPU_RUNS } from "@/config/app";
import { waitText } from "@/lib/ui/user-message";
import { gpuUnits } from "../run/server-languages";
import { db, noteBudget } from "./contract";
import { AGENT_GPU_ASK, budgetUsed, GPU_MIN_LEFT, refundGpuRun } from "./run-prep";
import { apiError, jsonError, type Session } from "./session";

export interface GpuWant { note: string; card: string; seconds: number; agent: { gpuOk: boolean } | null }

export async function machineGpu(session: Session, { note, card, seconds, agent }: GpuWant): Promise<{ seconds: number; back: () => Promise<void> } | Response> {
  const budget = agent ? await noteBudget(session, note) : null;
  if (agent && !budget && !agent.gpuOk) return jsonError(409, AGENT_GPU_ASK);
  if (budget) {
    const left = budget.proposal.gpu_minutes - budget.used;
    if (left < GPU_MIN_LEFT) return jsonError(409, budgetUsed(budget.proposal.gpu_minutes, budget.used));
    seconds = Math.min(seconds, Math.floor(left * 60));
  }
  const units = gpuUnits(seconds);
  const { data: wait, error } = await Promise.resolve(session.db.rpc("run_take", { per_day: GPU_RUNS.perDay, units })).catch((e: unknown) => ({ data: null, error: e }));
  if (error || typeof wait !== "number" || !Number.isFinite(wait)) {
    console.error("run_take failed", error ?? `unexpected answer: ${JSON.stringify(wait)}`);
    return apiError("server", 503, "run_server");
  }
  if (wait > 0) return jsonError(429, `${units === 1 ? "An hour" : `${units} hours`} on a GPU counts as ${units} of your ${GPU_RUNS.perDay} GPU runs a day, and there aren’t that many left. Enough free up in ${waitText(wait)}. Without gpu in front, the command runs on the CPU, which has no limit.`, wait);
  let row: string | null = null;
  if (budget) {
    // Kept as a finished run of the note's, so the plan's budget counts all the time it was given.
    const began = new Date();
    const kept = await db(session)!("server_runs")
      .insert({ status: "done", meta: { gpu: card, machine: note }, limit_sec: seconds, token_hash: createHash("sha256").update(randomUUID()).digest("hex"), started_at: began.toISOString(), finished_at: new Date(began.getTime() + seconds * 1000).toISOString() })
      .select("id")
      .single();
    if (kept.error) {
      console.error("machine: GPU time not recorded", kept.error);
      await refundGpuRun(session, { gpu: card });
      return apiError("server", 503, "run_server");
    }
    row = (kept.data as { id: string }).id;
  }
  return {
    seconds,
    back: async () => {
      await refundGpuRun(session, { gpu: card });
      if (row) await db(session)!("server_runs").delete().eq("id", row);
    },
  };
}
