// GET /api/github/callback?code=&state= — back from github.com. The code is exchanged with the verifier
// from this browser's cookie, so a code made for anyone else's connect is useless here; the key is sealed
// and saved, and the user returns to where they started with ?github=connected (or why not). Started by the
// Android app (lib/server/app-connect.ts), the tab goes back to it with the result sealed to its user.
// With a GitHub App, someone new picks its repositories on GitHub's page in between.
import { NextResponse } from "next/server";
import { appOrigin } from "@/lib/server/background-runs";
import { exchangeCode, GITHUB_COOKIE, mustChoose, saveGrant } from "@/lib/server/github";
import { connecting } from "@/lib/server/github-connect";
import { seal } from "@/lib/server/secret-box";
import { requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const { kept, app, next, end } = connecting(request);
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
  // Signed in, and no repository picked yet: that page is next, and it comes back to /api/github/installed.
  const page = await mustChoose(grant);
  if (!page) return end({ value: JSON.stringify(grant) });
  const res = NextResponse.redirect(page);
  res.cookies.set(GITHUB_COOKIE, JSON.stringify({ next, ...(app ? { app, grant: seal(JSON.stringify(grant)) } : {}) }), { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/api/github", maxAge: 1800 });
  return res;
}
