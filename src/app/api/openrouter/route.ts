// GET /api/openrouter — whether the user has OpenRouter connected (never returns the key).
// DELETE /api/openrouter — disconnects the user's OpenRouter key.
import { NextResponse } from "next/server";
import { disconnectOpenRouter, openRouterStatus } from "@/lib/server/openrouter";
import { jsonError, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  return NextResponse.json(await openRouterStatus(session), { headers: { "cache-control": "no-store" } });
}

export async function DELETE(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  if (!(await disconnectOpenRouter(session))) return jsonError(500, "Couldn't disconnect OpenRouter. Try again.");
  return NextResponse.json({ connected: false }, { headers: { "cache-control": "no-store" } });
}
