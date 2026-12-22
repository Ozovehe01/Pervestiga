// What a server run of a cell would get and cost, said before it runs (/api/runs/plan): the machine,
// why, how long it may take, and what it counts against. Written here so the web and the Android app
// say the same. Pure.
import { gpuUnits, LIMITS, type Gpu } from "@/lib/run/server-languages";

const GPU_MEMORY: Record<Gpu, number> = { T4: 16, L4: 24, A10G: 24, A100: 40, L40S: 48, "A100-80GB": 80, H100: 80 };

export function timeText(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}

export interface RunPlan {
  machine: string;
  /** Why this machine, when the code chose it; "" when the cell did. */
  why: string;
  time: string;
  cost: string;
  /** False when it can't start yet: the day's GPU runs left don't cover it, or it needs a permission. */
  ok: boolean;
  /** What would make it start: "hf-jobs", the user allowing runs on their own Hugging Face account. */
  offer?: "hf-jobs";
}

/** `runs`: the account's GPU runs a day and how many are used; null when they can't be read. */
export function planLines(run: { gpu: Gpu | null; timeoutSec: number }, reasons: readonly string[], runs: { perDay: number; used: number } | null): RunPlan {
  const why = reasons.length ? `Chosen from your code: ${reasons.join(", ")}.` : "";
  const time = `Stops after ${timeText(run.timeoutSec)} if it isn’t done.`;
  if (!run.gpu) return { machine: `${LIMITS.cpu} processor cores, ${LIMITS.memoryLimitMiB / 1024} GB of memory`, why, time, cost: "Free. It uses none of your GPU runs.", ok: true };
  const units = gpuUnits(run.timeoutSec);
  const machine = `${run.gpu} GPU, ${GPU_MEMORY[run.gpu]} GB`;
  if (!runs) return { machine, why, time, cost: `Counts as ${units} of your GPU runs a day.`, ok: true };
  const left = Math.max(0, runs.perDay - runs.used);
  const ok = units <= left;
  return { machine, why, time, cost: `Counts as ${units} of your ${runs.perDay} GPU runs a day. You have ${left} left now${ok ? "" : ", so it can’t start yet"}.`, ok };
}
