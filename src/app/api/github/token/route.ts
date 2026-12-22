// GET /api/github/token — the user's own GitHub key, for their own Android app: git in the phone's Linux
// reaches GitHub through the app, which adds it (engine GitGate.kt) and keeps it in memory only. Never
// given to a browser: a page's cookies don't open this, only the app's own sign-in does.
import { NextResponse } from "next/server";
import { bearerToken } from "@/lib/server/bearer";
import { githubAccess, GitHubSaid } from "@/lib/server/github";
import { jsonError, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!bearerToken(request.headers.get("authorization"))) return jsonError(403, "Only the app can ask for this.");
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  try {
    const g = await githubAccess(session);
    return NextResponse.json(g ? { token: g.a, login: g.u, id: g.id, repos: g.repos } : {}, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof GitHubSaid) return jsonError(503, e.message);
    throw e;
  }
}
