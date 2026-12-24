// DELETE /api/account: only with the account's own name typed: the username, or the email when none was chosen.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/server/session";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "ci-placeholder";
});

let username: string | null = null;
let email: string | undefined;
const rpc = vi.fn(async (name: string) => ({ data: name === "account_files" ? [] : null, error: null }));
const from = (table: string) => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: username ? { username } : null, error: null }), then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) };
  return table ? q : q;
};
vi.mock("@/lib/server/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/session")>()),
  requireSession: async () => ({ userId: "u1", email, db: { rpc, from, storage: { from: () => ({}) } } }) as unknown as Session,
}));
vi.mock("@/lib/server/sandbox", () => ({ deleteUserVolumes: async () => {}, stopRun: async () => {} }));
const { DELETE } = await import("@/app/api/account/route");
const ask = async (confirm: string) => (await DELETE(new Request("https://pervestiga.vercel.app/api/account", { method: "DELETE", body: JSON.stringify({ confirm }) }))).status;
const gone = () => rpc.mock.calls.some(([name]) => name === "delete_account");

beforeEach(() => {
  rpc.mockClear();
  username = null;
  email = "ada@example.com";
});

describe("deleting an account", () => {
  it("takes the username; the email doesn't do when there is one", async () => {
    username = "ada";
    expect([await ask("ada@example.com"), await ask("bob"), gone()]).toEqual([400, 400, false]);
    expect([await ask("@Ada"), gone()]).toEqual([200, true]);
  });
  it("takes the email when no username was chosen", async () => {
    expect([await ask("someone@example.com"), gone()]).toEqual([400, false]);
    expect([await ask("Ada@example.com"), gone()]).toEqual([200, true]);
  });
  it("never without a name to check, nor the demo account", async () => {
    email = undefined;
    expect([await ask("anything"), gone()]).toEqual([400, false]);
    username = "pervestiga_demo";
    expect([await ask("pervestiga_demo"), gone()]).toEqual([403, false]);
  });
});
