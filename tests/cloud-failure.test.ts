import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "anon";
});
import { CLOUD_FULL, cloudFailure } from "@/lib/server/cloud-failure";

describe("a cloud that can't start", () => {
  it("says so in plain words when our account may spend no more, and never the provider's", async () => {
    const e = new Error("/modal.client.ModalClient/SandboxCreateV2 RESOURCE_EXHAUSTED: Workspace ac-1 has exceeded its spend limit");
    for (const plain of [true, false]) {
      const r = cloudFailure(e, plain);
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: CLOUD_FULL, code: "notice" });
    }
  });
  it("is a server error for anything else", async () => {
    const r = cloudFailure(new Error("boom"));
    expect(r.status).toBe(502);
    expect((await r.json()).code).toBe("server");
  });
});
