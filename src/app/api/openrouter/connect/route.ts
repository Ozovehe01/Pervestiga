// GET /api/openrouter/connect?next= — "Connect OpenRouter": starts the PKCE sign-in. The verifier
// and state go in an httpOnly cookie for /api/openrouter only, for 30 minutes; the user goes to
// OpenRouter to authorize, and comes back to /api/openrouter/callback.
import { NextResponse } from "next/server";
import { appOrigin, newOpenRouterConnect, OPENROUTER_CONNECT_COOKIE, openRouterAuthorizeUrl } from "@/lib/server/openrouter";
import { canSeal } from "@/lib/server/secret-box";
import { requireSession } from "@/lib/server/session";
import { safeNext } from "@/lib/web/safe-next";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next") || "/settings");
  const session = await requireSession(request);
  if (session instanceof NextResponse) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, url));
  const back = (result: string) => NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}or=${result}`, url));
  if (!canSeal()) {
    console.error("openrouter connect: KEY_ENCRYPTION_SECRET is not set");
    return back("unavailable");
  }
  const { verifier, challenge, state } = newOpenRouterConnect();
  const res = NextResponse.redirect(openRouterAuthorizeUrl(appOrigin(request), challenge, state));
  res.cookies.set(OPENROUTER_CONNECT_COOKIE, JSON.stringify({ verifier, state, next }), {
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "lax",
    path: "/api/openrouter",
    maxAge: 1800,
  });
  return res;
}
