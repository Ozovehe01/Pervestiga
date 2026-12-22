// GET /api/github/connect?next= — "Connect GitHub": to github.com to sign in and tap Authorize, and back to
// /api/github/callback. The verifier and state wait in an httpOnly cookie for /api/github only, for 30 minutes.
import { NextResponse } from "next/server";
import { authorizeUrl, canSignIn, GITHUB_COOKIE, newConnect } from "@/lib/server/github";
import { appOrigin } from "@/lib/server/background-runs";
import { canSeal } from "@/lib/server/secret-box";
import { requireSession } from "@/lib/server/session";
import { safeNext } from "@/lib/web/safe-next";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next") || "/settings");
  const session = await requireSession(request);
  if (session instanceof NextResponse) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, url));
  if (!canSignIn() || !canSeal()) return NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}github=unavailable`, url));
  const { verifier, challenge, state } = newConnect();
  const res = NextResponse.redirect(authorizeUrl(appOrigin(request), challenge, state));
  res.cookies.set(GITHUB_COOKIE, JSON.stringify({ verifier, state, next }), { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/api/github", maxAge: 1800 });
  return res;
}
