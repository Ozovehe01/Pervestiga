// POST /api/connect/app {provider: "hf" | "hf-jobs" | "github", nonce, port?} — the Pervestiga app (Android, desktop) asks for a
// link that starts connecting one of them in its browser tab (lib/server/app-connect.ts,
// step 1). [port] is where the app waits for the answer on a computer. The link holds a sealed ticket for this user, provider and the app's nonce, for 10 minutes.
import { NextResponse } from "next/server";
import { z } from "zod";
import { appTicket, isPort, PROVIDERS } from "@/lib/server/app-connect";
import { appOrigin } from "@/lib/server/background-runs";
import { canSignIn } from "@/lib/server/github";
import { canSeal } from "@/lib/server/secret-box";
import { jsonError, readBody, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

const body = z.object({ provider: z.enum(PROVIDERS as [string, ...string[]]), nonce: z.string().regex(/^[\w-]{16,128}$/, "Bad request"), port: z.number().refine(isPort, "Bad request").optional() });

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const input = await readBody(request, (v) => body.safeParse(v));
  if (input instanceof NextResponse) return input;
  if (!canSeal()) {
    console.error("connect app: KEY_ENCRYPTION_SECRET is not set");
    return jsonError(503, "Connecting isn’t available right now. Try again later.");
  }
  if (input.provider === "github" && !canSignIn()) return jsonError(503, "Connecting with one tap isn’t set up yet. Paste a GitHub token instead.");
  const t = appTicket(session.userId, input.provider as (typeof PROVIDERS)[number], input.nonce, input.port);
  return NextResponse.json({ url: `${appOrigin(request)}/api/connect/start?${new URLSearchParams({ t })}` }, { headers: { "cache-control": "no-store" } });
}
