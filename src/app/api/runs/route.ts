// POST /api/runs — start a background server run (any server language; an hour, or what # timeout: asks, up to a day): answers at once
// with the run (RunState); the page polls GET /api/runs/[id]; the sandbox sends its result to
// /api/runs/[id]/complete, stored even if no page is open. Same checks as /api/run (run-prep.ts),
// plus how many runs one user may have going (MAX_ACTIVE_RUNS). A run on the user's own Hugging Face
// account (own-account.ts) also needs their permission there and their yes to the most it can cost.
import { NextResponse } from "next/server";
import { CLOUD_FULL, cloudFailure, cloudFull } from "@/lib/server/cloud-failure";
import { appOrigin, newRunToken, overdue, toRunState, type RunMeta } from "@/lib/server/background-runs";
import { hfJobsAccess } from "@/lib/server/hf-grant";
import { mostItCosts, OWN_NOT_ALLOWED, OWN_SETUP_SEC, ownQuestion } from "@/lib/server/own-account";
import { isRunning, startInBackground, startOnOwnAccount, stopRun } from "@/lib/server/sandbox";
import { prepareRun, refundGpuRun, runEnv, takeGpuRun } from "@/lib/server/run-prep";
import { apiError, jsonError, offerError } from "@/lib/server/session";
import { FriendlyError } from "@/lib/ui/user-message";
import { codeHash } from "@/lib/run/last-run";
import { MAX_ACTIVE_RUNS } from "@/lib/run/server-languages";

export const runtime = "nodejs";
// Starting can include building a new `# pip:` layer; the run itself never waits here.
export const maxDuration = 300;

const COLUMNS = "id, status, started_at, limit_sec, notice, result, error, sandbox_id";

export async function POST(request: Request) {
  const run = await prepareRun(request, false);
  if (run instanceof NextResponse) return run;
  const from = run.session.db.from;
  if (!from) return apiError("server", 500, "run_server");

  const own = run.own;
  const access = own ? await hfJobsAccess(run.session, appOrigin(request)) : null;
  if (own) {
    if (!access) return offerError(403, OWN_NOT_ALLOWED, "hf-jobs");
    const most = mostItCosts(own, run.directives.timeoutSec);
    if (run.spendOk < most) return offerError(409, ownQuestion(own, run.directives.timeoutSec), "spend", most);
  }

  // Runs still going (a "running" row past its deadline is lost: marked failed, not counted).
  const { data: active, error } = await from("server_runs").select("id, started_at, limit_sec, sandbox_id").eq("status", "running");
  if (error) {
    console.error("server_runs read failed", error);
    return apiError("server", 503, "run_server");
  }
  // (One on the user's own account may have waited there for a machine: it is asked about first.)
  const lost: string[] = [];
  for (const r of (active ?? []).filter((r) => overdue(r.started_at, r.limit_sec))) {
    if (!(r.sandbox_id?.startsWith("hf:") && (await isRunning(r.sandbox_id, () => hfJobsAccess(run.session, appOrigin(request)))))) lost.push(r.id);
  }
  if (lost.length) await from("server_runs").update({ status: "failed", error: "The server run ended without a result. Run it again.", finished_at: new Date().toISOString() }).in("id", lost);
  const going = (active ?? []).length - lost.length;
  const max = MAX_ACTIVE_RUNS;
  if (going >= max) return jsonError(429, `You have ${going} server run${going === 1 ? "" : "s"} going (at most ${max}). Wait for one to finish, or stop one.`);

  // Their own account's GPU isn't one of the day's GPU runs, here and below.
  const counted = own ? { ...run.directives, gpu: null } : run.directives;
  const refused = await takeGpuRun(run.session, counted);
  if (refused) return refused;
  const env = await runEnv(run.session, request, run.code, run.cellId);
  const { token, hash } = newRunToken();
  const meta: RunMeta = { language: run.language, gpu: counted.gpu, network: own ? "on" : run.directives.network, codeHash: codeHash(run.code) };
  const inserted = await from("server_runs")
    .insert({ cell_id: run.cellId ?? null, limit_sec: run.directives.timeoutSec + (own ? OWN_SETUP_SEC : 0), token_hash: hash, notice: run.notice || null, meta })
    .select(COLUMNS)
    .single();
  if (inserted.error || !inserted.data) {
    await refundGpuRun(run.session, counted);
    if ((inserted.error as { code?: string } | null)?.code === "P0001") {
      return jsonError(429, `You have ${max} server runs going (at most ${max}). Wait for one to finish, or stop one.`);
    }
    console.error("server_runs insert failed", inserted.error);
    return apiError("server", 503, "run_server");
  }
  const row = inserted.data;
  const origin = appOrigin(request);
  const callback = `${origin}/api/runs/${row.id}/complete`;
  if (own && access) {
    try {
      const id = await startOnOwnAccount(access, run.code, run.directives, own, env, { callback, token });
      const kept = await from("server_runs").update({ sandbox_id: id }).eq("id", row.id);
      // Nobody could follow or stop it: it must not go on at the user's cost.
      if (kept.error) {
        await stopRun(id, async () => access);
        throw kept.error;
      }
    } catch (e) {
      console.error("own-account run start failed", e);
      const said = e instanceof FriendlyError ? e.message : "The run couldn’t start on your Hugging Face account. Try again in a minute.";
      await from("server_runs").update({ status: "failed", error: said, finished_at: new Date().toISOString() }).eq("id", row.id);
      return jsonError(502, said);
    }
    return NextResponse.json(toRunState(row));
  }
  try {
    const { sandboxId, note } = await startInBackground(run.language, run.code, run.directives, env, { callback, token, appHost: new URL(origin).host, userId: run.session.userId });
    await from("server_runs").update({ sandbox_id: sandboxId, ...(note ? { meta: { ...meta, note } } : {}) }).eq("id", row.id);
  } catch (e) {
    console.error("background run start failed", e);
    // It never started: not one of the day's GPU runs.
    await refundGpuRun(run.session, counted);
    await from("server_runs").update({ status: "failed", error: cloudFull(e) ? CLOUD_FULL : "The server run couldn’t start. Run it again.", finished_at: new Date().toISOString() }).eq("id", row.id);
    return cloudFailure(e, false);
  }
  return NextResponse.json(toRunState(row));
}
