// AI needs no connection (one Claude for everyone), and nobody can see another account's usage.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

describe("AI without connecting", () => {
  it("usage: the user's own; no admin view of anyone's", () => {
    expect(src("lib/server/account.ts")).not.toMatch(/admin/i);
    expect(src("lib/server/llm.ts")).toContain('session.db.rpc("ai_spent", { credits })');
    expect(src("app/api/usage/route.ts")).not.toMatch(/rpc\("ai_key"\)/); // viewing usage never touches the AI key
  });
});
