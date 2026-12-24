// DELETE /api/account — deletes the signed-in person's account and everything in it, for good.
// The body must carry their username ({ confirm: "<username>" }; their email if they never chose one), typed by them, so a stray request
// can't do it. Order: stop their running server runs, delete their stored files (datasets, run
// outputs) and their server volumes (lab, download cache), then the account itself (delete_account:
// every table keyed to it goes with it). Works from the web (cookie) and the Android app (Bearer).
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, jsonError, requireSession } from "@/lib/server/session";
import { hfJobsAccess } from "@/lib/server/hf-grant";
import { appOrigin } from "@/lib/server/huggingface";
import { deleteUserVolumes, stopRun } from "@/lib/server/sandbox";

export const runtime = "nodejs";

const body = z.object({ confirm: z.string().trim().min(1).max(320) });
const DEMO = "pervestiga_demo";

export async function DELETE(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const { db, userId, email } = session;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !db.from || !db.storage) return jsonError(400, "Type your username to confirm.");

  const { data: profile } = await db.from("profiles").select("username").eq("user_id", userId).maybeSingle();
  const username = (profile as { username?: string } | null)?.username ?? "";
  const name = username || email;
  if (!name || parsed.data.confirm.replace(/^@/, "").toLowerCase() !== name.toLowerCase()) return jsonError(400, `That isn't your ${username ? "username" : "email"}. Type it exactly to confirm.`);
  if (username === DEMO) return jsonError(403, "The demo account can't be deleted.");

  // Running server runs: stop them so nothing writes back after the account is gone.
  const { data: runs } = await db.from("server_runs").select("sandbox_id").eq("user_id", userId).eq("status", "running");
  await Promise.all(((runs ?? []) as { sandbox_id: string | null }[]).map((r) => (r.sandbox_id ? stopRun(r.sandbox_id, () => hfJobsAccess(session, appOrigin(request))).catch(() => {}) : null)));

  // Stored files, as the user (the bucket rules allow only their own folder).
  const { data: files, error: listError } = await db.rpc("account_files");
  if (listError) return apiError("server", 500);
  const byBucket = new Map<string, string[]>();
  for (const f of (files ?? []) as { bucket: string; path: string }[]) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await db.storage.from(bucket).remove(paths.slice(i, i + 100));
      if (error) return apiError("server", 500);
    }
  }

  // Server volumes: best effort (a missing one is fine; Modal unconfigured shouldn't block deletion).
  await deleteUserVolumes(userId).catch(() => {});

  const { error } = await db.rpc("delete_account");
  if (error) return apiError("server", 500);
  return NextResponse.json({ deleted: true }, { headers: { "cache-control": "no-store" } });
}
