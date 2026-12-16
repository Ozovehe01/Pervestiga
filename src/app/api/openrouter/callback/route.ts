// GET /api/openrouter/callback?code=&state= — the user is back from OpenRouter. The code is
// exchanged with the PKCE verifier from this browser's cookie, the key is sealed
// (lib/server/secret-box.ts) and saved in private.ai_keys, and the user returns with
// ?or=connected (or ?or=failed / ?or=cancelled / ?or=expired). When the Android app started the
// connect (lib/server/app-connect.ts), the browser tab returns to the app with the key sealed.
import { NextResponse } from "next/server";
import { appReturn, appReturnPage, type AppConnect } from "@/lib/server/app-connect";
import { exchangeOpenRouterCode, OPENROUTER_CONNECT_COOKIE, saveOpenRouterKey } from "@/lib/server/openrouter";
import { requireSession } from "@/lib/server/session";
import { safeNext } from "@/lib/web/safe-next";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const cookie = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${OPENROUTER_CONNECT_COOKIE}=`));
  let saved: { verifier?: string; state?: string; next?: string; app?: AppConnect } = {};
  try {
    saved = JSON.parse(decodeURIComponent(cookie?.slice(OPENROUTER_CONNECT_COOKIE.length + 1) ?? "%7B%7D")) as typeof saved;
  } catch {
    // unreadable cookie: treated as none
  }
  const next = safeNext(saved.next || "/settings");
  const back = (result: string) => {
    const res = NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}or=${result}`, url));
    res.cookies.set(OPENROUTER_CONNECT_COOKIE, "", { path: "/api/openrouter", maxAge: 0 });
    return res;
  };
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  const returnedState = url.searchParams.get("state");

  const app = saved.app;
  if (app && typeof app.uid === "string" && typeof app.nonce === "string") {
    const toApp = (outcome: { value: string } | { error: string }) => {
      const res = appReturnPage("openrouter", appReturn("openrouter", app, outcome), "value" in outcome);
      res.headers.append("set-cookie", `${OPENROUTER_CONNECT_COOKIE}=; Path=/api/openrouter; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
      return res;
    };
    if (!code) {
      console.error("openrouter callback (app): no code", error ?? "");
      return toApp({ error: error && error !== "access_denied" ? "failed" : "cancelled" });
    }
    if (!saved.verifier || !saved.state || (returnedState && returnedState !== saved.state)) {
      console.error("openrouter callback (app): state or verifier mismatch");
      return toApp({ error: "failed" });
    }
    const key = await exchangeOpenRouterCode(code, saved.verifier);
    if (!key) return toApp({ error: "failed" });
    console.log("openrouter callback (app): connected");
    return toApp({ value: key });
  }

  const session = await requireSession(request);
  if (session instanceof NextResponse) {
    console.error("openrouter callback: not signed in to Pervestiga");
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, url));
  }
  if (!code) {
    console.error("openrouter callback: no code", error ?? "");
    return back(error && error !== "access_denied" ? "failed" : "cancelled");
  }
  if (!saved.verifier || !saved.state) {
    console.error("openrouter callback: no connect cookie");
    return back("expired");
  }
  if (returnedState && returnedState !== saved.state) {
    console.error("openrouter callback: state does not match");
    return back("failed");
  }
  const key = await exchangeOpenRouterCode(code, saved.verifier);
  if (!key) return back("failed");
  if (!(await saveOpenRouterKey(session, key))) return back("failed");
  console.log("openrouter callback: connected");
  return back("connected");
}
