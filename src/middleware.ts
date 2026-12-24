import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { afterSignIn } from "@/lib/web/safe-next";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/web/env";

// Keeps a browser's sign-in fresh where one is used: sign in, the account page, a note shared with
// invited people, and the API (the app sends its own token there). The information pages don't look.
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
  // API routes answer 401 themselves instead of redirecting.
  const path = request.nextUrl.pathname;
  const to = !user && path === "/account" ? "/login" : user && path === "/login" ? afterSignIn(request.nextUrl.searchParams.get("next")) : null;
  if (!to) return response;
  const go = NextResponse.redirect(new URL(to, request.url));
  response.cookies.getAll().forEach((c) => go.cookies.set(c)); // a sign-in renewed just now goes along
  return go;
}

export const config = {
  matcher: ["/login", "/account", "/s/:path*", "/api/((?!csp-report|runs/[^/]+/complete|git/).*)"],
};
