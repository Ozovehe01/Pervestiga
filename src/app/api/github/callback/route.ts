// GET /api/github/callback?code=&state= — back from github.com. The code is exchanged with the verifier
// from this browser's cookie, so a code made for anyone else's connect is useless here; the key is sealed
// and saved, and the user returns to where they started with ?github=connected (or why not). Started by the
// Android app (lib/server/app-connect.ts), the tab goes back to it with the result sealed to its user.
import { NextResponse } from "next/server";
import { appReturn, appReturnPage, type AppConnect } from "@/lib/server/app-connect";
import { appOrigin } from "@/lib/server/background-runs";
import { exchangeCode, GITHUB_COOKIE, saveGrant } from "@/lib/server/github";
import { requireSession } from "@/lib/server/session";
import { safeNext } from "@/lib/web/safe-next";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const cookie = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${GITHUB_COOKIE}=`));
  let kept: { verifier?: string; state?: string; next?: string; app?: AppConnect } = {};
  try {
    kept = JSON.parse(decodeURIComponent(cookie?.slice(GITHUB_COOKIE.length + 1) ?? "%7B%7D")) as typeof kept;
  } catch {
    // unreadable: as if there were none
  }
  const app = kept.app && typeof kept.app.uid === "string" && typeof kept.app.nonce === "string" ? kept.app : null;
  const next = safeNext(kept.next || "/settings");
  const end = (outcome: { value: string } | { error: string }) => {
    const res = app
      ? appReturnPage("github", appReturn("github", app, outcome), "value" in outcome)
      : NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}github=${"value" in outcome ? "connected" : outcome.error}`, url));
    res.headers.append("set-cookie", `${GITHUB_COOKIE}=; Path=/api/github; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    return res;
  };
  const code = url.searchParams.get("code");
  if (!code) return end({ error: ["access_denied", null].includes(url.searchParams.get("error")) ? "cancelled" : "failed" });
  if (!kept.verifier || !kept.state) return end({ error: "expired" });
  if (url.searchParams.get("state") !== kept.state) return end({ error: "failed" });
  const session = app ? null : await requireSession(request);
  if (session instanceof NextResponse) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, url));
  const grant = await exchangeCode(appOrigin(request), code, kept.verifier);
  if (!grant) return end({ error: "failed" });
  if (session) {
    try {
      await saveGrant(session, grant);
    } catch {
      return end({ error: "failed" });
    }
  }
  return end({ value: JSON.stringify(grant) });
}
