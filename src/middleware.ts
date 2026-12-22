import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/web/env";

// Signed-out visitors may see these; signed-in users are sent home from /login.
const AUTH_PATHS = ["/login"];
// Reachable signed in or out (the email confirmation link; the landing example note and its outputs; shared notes).
const OPEN_PATHS = ["/.well-known/", "/auth/", "/privacy", "/terms", "/security", "/guide", "/android", "/free", "/example", "/s/"];
// The signed-in app: a signed-out visit goes to sign in, then back. Any other unknown address answers
// "Page not found" (as it should) instead of asking a visitor to sign in for a page that doesn't exist.
const APP_PATHS = ["/connections", "/data", "/deleted", "/figures", "/map", "/models", "/n/", "/p/", "/settings", "/welcome"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const sb = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await sb.auth.getUser();
  const path = request.nextUrl.pathname;
  const isAuthPage = AUTH_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  // API routes answer 401 themselves instead of redirecting.
  if (OPEN_PATHS.some((p) => path.startsWith(p))) return response;
  const isAppPage = APP_PATHS.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`));
  if (!user && isAppPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  if (user && isAuthPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!api/csp-report|api/runs/[^/]+/complete|_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|workers/|vendor/|icons/|sample-outputs/|.*\\.(?:svg|png|jpg|webp|wasm|html|txt)$).*)"],
};
