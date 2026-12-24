// The site is information and downloads: the notebook is the app. What must stay reachable here is what the
// app and people's saved links use; the notebook's old addresses lead to the account page.
import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import nextConfig from "../next.config";

const pages = (dir: string, at = ""): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() && e.name !== "api" ? pages(`${dir}/${e.name}`, `${at}/${e.name}`) : e.name === "page.tsx" ? [at || "/"] : []));

describe("the site's pages", () => {
  it("are the information, sign in and the account, and shared notes: no notebook", () => {
    expect(pages("src/app").sort()).toEqual(["/", "/account", "/android", "/guide", "/login", "/pricing", "/privacy", "/s/[token]", "/s/[token]/out/[cell]/[index]", "/security", "/terms", "/windows"]);
  });

  it("the notebook's old addresses lead to the account page, where its notes can be downloaded", async () => {
    const to = new Map((await nextConfig.redirects!()).map((r) => [r.source, r.destination]));
    for (const old of ["/n/:path*", "/p/:path*", "/connections", "/data", "/deleted", "/figures", "/map", "/models", "/settings", "/welcome"]) expect(to.get(old), old).toBe("/account");
  });

  it("the app's server answers from here: its routes are in the checkout", () => {
    for (const r of ["account", "agent", "agent/away", "connect/app", "connect/finish", "connect/start", "data-keys", "data/fetch", "data/search", "fix", "git/[...path]", "github", "github/callback", "github/installed", "github/token", "hf/callback", "lab", "lab/download", "lab/get", "lab/models", "lab/push", "lab/try", "machine", "papers/search", "run", "runs", "runs/[id]", "runs/[id]/complete", "runs/plan", "see", "share/copy", "share/invite", "share/refresh", "share/view", "usage"])
      expect(existsSync(`src/app/api/${r}/route.ts`), r).toBe(true);
    expect(existsSync("src/app/auth/confirm/route.ts")).toBe(true); // the link in the app's confirmation email
  });

  it("only what uses a sign-in looks for one; the information pages don't", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
    const { config } = await import("@/middleware");
    expect(config.matcher).toEqual(["/login", "/account", "/s/:path*", "/api/((?!csp-report|runs/[^/]+/complete|git/).*)"]);
  });
});
