// A connect to GitHub on its way (app/api/github/{callback,installed}): what this browser's cookie keeps of
// it, and how it ends: back where it started, or back in the Android app.
import { NextResponse } from "next/server";
import { safeNext } from "../web/safe-next";
import { appReturn, appReturnPage, type AppConnect } from "./app-connect";
import { GITHUB_COOKIE } from "./github";

export function connecting(request: Request) {
  const cookie = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${GITHUB_COOKIE}=`));
  let kept: { verifier?: string; state?: string; next?: string; app?: AppConnect; /** Sealed: signed in for the app, waiting for its repositories to be picked. */ grant?: string } = {};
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
      : NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}github=${"value" in outcome ? "connected" : outcome.error}`, request.url));
    res.headers.append("set-cookie", `${GITHUB_COOKIE}=; Path=/api/github; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    return res;
  };
  return { kept, app, next, end };
}
