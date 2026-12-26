// GET /api/connect/start?t=<ticket> — the app's browser tab starts connecting (lib/server/app-connect.ts,
// step 2): the same PKCE sign-in as the web's own Connect buttons, with the cookie noting the app's
// user and nonce, so the callback returns to the app instead of a page.
import { NextResponse } from "next/server";
import { lastPage, openTicket } from "@/lib/server/app-connect";
import { authorizeUrl, GITHUB_COOKIE, newConnect } from "@/lib/server/github";
import { appOrigin, HF_CONNECT_COOKIE, hfAuthorizeUrl, HF_JOBS_SCOPES, HF_SCOPES, newHfConnect } from "@/lib/server/huggingface";

export const runtime = "nodejs";

export function GET(request: Request) {
  const url = new URL(request.url);
  const ticket = openTicket(url.searchParams.get("t"));
  if (!ticket) return lastPage("This link has expired", "Start again from Connect in Pervestiga.", 400);
  const app = { uid: ticket.u, nonce: ticket.n, ...(ticket.b ? { port: ticket.b } : {}) };
  const cookie = { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax" as const, maxAge: 1800 };
  if (ticket.p === "github") {
    const { verifier, challenge, state } = newConnect();
    const res = NextResponse.redirect(authorizeUrl(appOrigin(request), challenge, state));
    res.cookies.set(GITHUB_COOKIE, JSON.stringify({ verifier, state, next: "/settings", app }), { ...cookie, path: "/api/github" });
    return res;
  }
  const jobs = ticket.p === "hf-jobs";
  const { verifier, challenge, state } = newHfConnect();
  const res = NextResponse.redirect(hfAuthorizeUrl(appOrigin(request), challenge, state, jobs ? HF_JOBS_SCOPES : HF_SCOPES));
  res.cookies.set(HF_CONNECT_COOKIE, JSON.stringify({ verifier, state, next: "/settings", app, ...(jobs ? { jobs } : {}) }), { ...cookie, path: "/api/hf" });
  return res;
}
