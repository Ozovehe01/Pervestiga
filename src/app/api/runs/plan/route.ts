// POST /api/runs/plan { language, code } — what a server run of this code would get and cost
// (lib/server/run-plan.ts), for "Where it runs". Starts nothing and counts nothing.
import { NextResponse } from "next/server";
import { prepareRun } from "@/lib/server/run-prep";
import { planLines } from "@/lib/server/run-plan";
import { GPU_RUNS } from "@/config/app";
import { chooseCompute } from "@/lib/run/compute";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const run = await prepareRun(request, false);
  if (run instanceof NextResponse) return run;
  const d = run.directives;
  const reasons = d.gpuChoice === "auto" ? chooseCompute(run.language, run.code).reasons : [];
  let runs: { perDay: number; used: number } | null = null;
  if (d.gpu) {
    const mine = await Promise.resolve(run.session.db.rpc("my_usage")).then((r) => (r.error ? null : (r.data as Record<string, unknown> | null)), () => null);
    if (mine && typeof mine.server_runs_24h === "number") runs = { perDay: Math.max(GPU_RUNS.perDay, Number(mine.gpu_extra_per_day) || 0), used: mine.server_runs_24h };
  }
  return NextResponse.json(planLines(d, reasons, runs), { headers: { "cache-control": "no-store" } });
}
