import type { NextConfig } from "next";

// Content-Security-Policy, nonce-free so static pages and Next's inline scripts keep working.
// Shipped as Report-Only first: a shared note's charts (Plotly / Vega / Bokeh, which build their own code),
// KaTeX, Supabase (signed Storage URLs), Google sign-in and Vercel. Promote to enforcing once the browser
// reports are clean.
// The parts that can't break anything are enforced now (ENFORCED_CSP, X-Frame-Options, etc.).
// Violations are reported to /api/csp-report (logged as "csp-violation" lines in the Vercel logs):
// promote CSP to Content-Security-Policy once those logs are clean.
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://*.supabase.co";
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://cdn.jsdelivr.net https://cdn.plot.ly https://cdn.bokeh.org https://accounts.google.com/gsi/client https://vercel.live",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style https://cdn.jsdelivr.net",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://cdn.jsdelivr.net",
  `connect-src 'self' ${supabase} https://cdn.jsdelivr.net https://accounts.google.com/gsi/ https://vercel.live wss://ws-us3.pusher.com`,
  "frame-src https://accounts.google.com/gsi/ https://vercel.live",
  `media-src 'self' data: blob: ${supabase}`, // a run's videos play from their signed Storage address
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "report-uri /api/csp-report",
  "report-to csp",
].join("; ");
const ENFORCED_CSP = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'";
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: ENFORCED_CSP },
  { key: "Content-Security-Policy-Report-Only", value: CSP },
  { key: "Reporting-Endpoints", value: 'csp="/api/csp-report"' },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Which build this is (config/build.ts), as /api/version answers.
  env: { NEXT_PUBLIC_APP_BUILD: process.env.VERCEL_GIT_COMMIT_SHA ?? "dev" },
  poweredByHeader: false,
  // Files the routes read as they run: what is sent to a machine along with the code, and a link's picture's letters.
  outputFileTracingIncludes: {
    "/s/*/opengraph-image*": ["./src/app/fonts/archivo-*.ttf"],
    "/api/machine": ["./src/lib/server/pv_machine.py", "./src/lib/server/pv_shell.sh", "./src/lib/server/pv_get.sh", "./src/lib/server/pv_gh.py", "./src/lib/server/pv_complete.sh"],
    "/api/lab/try": ["./public/workers/pv_capture.py", "./src/lib/server/pv_get.sh"],
    "/api/run": ["./public/workers/pv_capture.py", "./src/lib/server/pv_get.sh", "./public/workers/pypi-names.json"],
    "/api/runs": ["./public/workers/pv_capture.py", "./src/lib/server/pv_get.sh", "./public/workers/pypi-names.json", "./src/lib/server/pv_job.py", "./src/lib/server/pv_own.py"],
  },
  // Addresses someone may have kept. The examples were taken down; the notebook's own pages lead to the
  // account page, where its notes can be downloaded.
  async redirects() {
    const to = (destination: string) => (source: string) => ({ source, destination, permanent: false });
    return [
      ...["/examples", "/example", "/example/:path*"].map(to("/")),
      to("/pricing")("/free"),
      ...["/n/:path*", "/p/:path*", "/connections", "/data", "/deleted", "/figures", "/map", "/models", "/settings", "/welcome"].map(to("/account")),
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

export default nextConfig;
