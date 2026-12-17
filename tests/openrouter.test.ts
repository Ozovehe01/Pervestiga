// OpenRouter OAuth PKCE, GLM 5.3 direct selection, and automatic failover when user credits run
// out or Claude API is unavailable.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPENROUTER_MODELS } from "@/config/app";
import type { Session } from "@/lib/server/session";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "ci-placeholder";
});

const rpc = vi.fn<Session["db"]["rpc"]>();
let user: string | null = "u1";
vi.mock("@/lib/server/session", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/server/session")>();
  return { ...real, requireSession: async () => (user ? ({ userId: user, db: { rpc } } satisfies Session) : real.apiError("session", 401)) };
});

const { GET: connectRoute } = await import("@/app/api/openrouter/connect/route");
const { GET: callbackRoute } = await import("@/app/api/openrouter/callback/route");
const { GET: statusRoute, DELETE: deleteRoute } = await import("@/app/api/openrouter/route");
const { POST: appLink } = await import("@/app/api/connect/app/route");
const { GET: appStart } = await import("@/app/api/connect/start/route");
const { POST: appFinish } = await import("@/app/api/connect/finish/route");
const { open, seal } = await import("@/lib/server/secret-box");
const { claudeToOpenAI, flatChat, openRouterKeyHash, strictChat, stripThinkTags } = await import("@/lib/server/openrouter");
const { askModel, askVision, GLM_SLOW, GLM_UNREADABLE, OPENROUTER_NEEDED, OPENROUTER_REVOKED } = await import("@/lib/server/llm");

const SITE = "https://pervestiga.vercel.app";
const FAKE_OR_KEY = "sk-or-v1-" + "a".repeat(64);
const net = vi.fn<typeof fetch>();
const jsonRes = (v: unknown, s = 200) => new Response(JSON.stringify(v), { status: s, headers: { "content-type": "application/json" } });
const session = (): Session => ({ userId: "u1", db: { rpc } });

beforeEach(() => {
  user = "u1";
  rpc.mockReset().mockResolvedValue({ data: null, error: null } as never);
  net.mockReset();
  vi.stubGlobal("fetch", net);
  vi.stubEnv("KEY_ENCRYPTION_SECRET", "s".repeat(48));
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-key-0000000000000000");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("OpenRouter PKCE OAuth (web & Android app-connect)", () => {
  it("web connect -> callback seals and saves key in private.ai_keys, and status never leaks the key", async () => {
    const start = await connectRoute(new Request(`${SITE}/api/openrouter/connect?next=%2Fsettings`));
    expect(start.status).toBe(307);
    const loc = new URL(start.headers.get("location")!);
    expect(`${loc.origin}${loc.pathname}`).toBe("https://openrouter.ai/auth");
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
    expect(loc.searchParams.get("callback_url")).toBe(`${SITE}/api/openrouter/callback`);

    const cookie = start.headers.get("set-cookie")!.split(";")[0]!;
    const state = loc.searchParams.get("state")!;
    net.mockResolvedValueOnce(jsonRes({ key: FAKE_OR_KEY }));

    const cb = await callbackRoute(new Request(`${SITE}/api/openrouter/callback?code=auth_123&state=${state}`, { headers: { cookie } }));
    expect(cb.status).toBe(307);
    expect(cb.headers.get("location")).toBe(`${SITE}/settings?or=connected`);

    const saveCall = rpc.mock.calls.find((c) => c[0] === "set_ai_key")! as [string, { provider: string; key: string; key_hash: string }];
    expect(saveCall[1].provider).toBe("openrouter");
    expect(saveCall[1].key.startsWith("enc:v1:")).toBe(true);
    expect(open(saveCall[1].key)).toBe(FAKE_OR_KEY);
    expect(saveCall[1].key_hash).toBe(openRouterKeyHash(FAKE_OR_KEY));

    rpc.mockResolvedValueOnce({ data: { provider: "openrouter", key_hash: saveCall[1].key_hash, connected_at: "2026-12-16T00:00:00Z", used_at: null }, error: null } as never);
    const st = await (await statusRoute(new Request(`${SITE}/api/openrouter`))).json();
    expect(st).toMatchObject({ connected: true, keyHash: saveCall[1].key_hash, manageUrl: `https://openrouter.ai/keys/${saveCall[1].key_hash}` });
    expect(JSON.stringify(st)).not.toContain(FAKE_OR_KEY);

    const del = await deleteRoute(new Request(`${SITE}/api/openrouter`, { method: "DELETE" }));
    expect(del.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("set_ai_key", { provider: "openrouter", key: "", key_hash: "" });
  });

  it("Android app-connect handoff seals the OpenRouter key back to pervestiga://connected and finishes", async () => {
    const nonce = "n".repeat(24);
    const linkRes = await appLink(new Request(`${SITE}/api/connect/app`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "openrouter", nonce }) }));
    expect(linkRes.status).toBe(200);
    const { url } = (await linkRes.json()) as { url: string };
    const tab = await appStart(new Request(url));
    const cookie = tab.headers.get("set-cookie")!.split(";")[0]!;
    const loc = new URL(tab.headers.get("location")!);
    expect(`${loc.origin}${loc.pathname}`).toBe("https://openrouter.ai/auth");

    net.mockResolvedValueOnce(jsonRes({ key: FAKE_OR_KEY }));
    user = null;
    const html = await (await callbackRoute(new Request(`${SITE}/api/openrouter/callback?code=app_code&state=${loc.searchParams.get("state")}`, { headers: { cookie } }))).text();
    const href = /<a href="([^"]+)"/.exec(html)![1]!.replace(/&amp;/g, "&");
    const r = new URL(href).searchParams.get("r")!;
    user = "u1";
    const fin = await appFinish(new Request(`${SITE}/api/connect/finish`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ r }) }));
    expect(await fin.json()).toEqual({ provider: "openrouter" });
    const saveCall = rpc.mock.calls.find((c) => c[0] === "set_ai_key")! as [string, { key: string }];
    expect(open(saveCall[1].key)).toBe(FAKE_OR_KEY);
  });
});

describe("GLM 5.3 routing and automatic failover", () => {
  it("strips <think> blocks and converts Claude turns (including tool_use/tool_result) to OpenAI format", () => {
    expect(stripThinkTags("<think>internal reasoning</think>\n{\"ok\":true}")).toBe('{"ok":true}');
    const converted = claudeToOpenAI("System rules", [
      { role: "user", content: [{ type: "text", text: "Hi" }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "secret", signature: "sig" } as never, { type: "text", text: "Calling" }, { type: "tool_use", id: "t1", name: "run_cell", input: { cell: 1 } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "42" }] },
    ]);
    expect(converted).toEqual([
      { role: "system", content: "System rules" },
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Calling", tool_calls: [{ id: "t1", type: "function", function: { name: "run_cell", arguments: '{"cell":1}' } }] },
      { role: "tool", tool_call_id: "t1", content: "42" },
    ]);
  });

  it("sends a chat every provider accepts: no null content, no orphan or unanswered tool turns, alternating users", () => {
    const strict = strictChat([
      { role: "system", content: "S" },
      { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "read_note", arguments: "{}" } }, { id: "b", type: "function", function: { name: "run_cell", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "a", content: "note" },
      { role: "tool", tool_call_id: "zzz", content: "stray" },
      { role: "user", content: "Yo" },
    ]);
    expect(strict).toEqual([
      { role: "system", content: "S" },
      { role: "user", content: "Go on." },
      { role: "assistant", content: "", tool_calls: [{ id: "a", type: "function", function: { name: "read_note", arguments: "{}" } }, { id: "b", type: "function", function: { name: "run_cell", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "a", content: "note" },
      { role: "tool", tool_call_id: "b", content: "No result." },
      { role: "user", content: "Tool result:\nstray\n\nYo" },
    ]);
    const flat = flatChat(strict);
    expect(flat.some((m) => m.role === "tool" || ("tool_calls" in m && m.tool_calls))).toBe(false);
    expect(flat.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(flat[2]!.content).toContain("[called read_note {}]");
  });

  it("a request a provider rejects as written goes once more as plain text; a second refusal says what OpenRouter said", async () => {
    const sealed = seal(FAKE_OR_KEY);
    rpc.mockResolvedValue({ data: { provider: "openrouter", key: sealed }, error: null } as never);
    const history = [
      { role: "user" as const, content: "Fit a model" },
      { role: "assistant" as const, content: "", tool_calls: [{ id: "t1", type: "function" as const, function: { name: "run_cell", arguments: "{}" } }] },
      { role: "tool" as const, tool_call_id: "t1", content: "ok" },
      { role: "user" as const, content: "Yo" },
    ];
    net.mockResolvedValueOnce(jsonRes({ error: { code: 400, message: "Provider returned error", metadata: { provider_name: "Z.AI", raw: '{"error":{"message":"invalid tool_call_id"}}' } } }, 400));
    net.mockResolvedValueOnce(jsonRes({ model: "z-ai/glm-5.3:free", choices: [{ finish_reason: "stop", message: { content: "approved" } }] }));
    const ok = await askModel(session(), "glm", "agent", history, (c) => ({ c }));
    expect(await ok.json()).toEqual({ c: "approved" });
    const second = JSON.parse(String(net.mock.calls[1]![1]!.body)) as { messages: Array<{ role: string }> };
    expect(second.messages.some((m) => m.role === "tool")).toBe(false);

    net.mockReset();
    net.mockImplementation(async () => jsonRes({ error: { code: 400, message: "Provider returned error", metadata: { provider_name: "Z.AI", raw: '{"error":{"message":"bad request"}}' } } }, 400));
    const no = await askModel(session(), "glm", "agent", history, (c) => ({ c }));
    expect(no.status).toBe(502);
    const said = ((await no.json()) as { error: string }).error;
    expect(said).toContain("OpenRouter turned the request down (400: Provider returned error (Z.AI): bad request)");
    expect(said).not.toMatch(/our side/);
    expect(net).toHaveBeenCalledTimes(2);
  });

  it("a GLM reply still coming when time runs out is a timeout, not \"no choice\"", async () => {
    const sealed = seal(FAKE_OR_KEY);
    rpc.mockResolvedValue({ data: { provider: "openrouter", key: sealed }, error: null } as never);
    net.mockImplementation(async () => {
      const body = new ReadableStream({
        start(c) {
          c.error(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    });
    const res = await askModel(session(), "glm", "agent", [{ role: "user", content: "hi" }], (c) => ({ c }));
    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({ error: GLM_SLOW });
  });

  it("a GLM reply that can't be read is asked again, then named for what it is", async () => {
    const sealed = seal(FAKE_OR_KEY);
    rpc.mockResolvedValue({ data: { provider: "openrouter", key: sealed }, error: null } as never);
    net.mockImplementation(async () => jsonRes({ model: "z-ai/glm-5.3:free", choices: [{ finish_reason: "stop", message: { content: "garbage" } }] }));
    const res = await askModel(session(), "glm", "agent", [{ role: "user", content: "hi" }], () => {
      throw new Error("unreadable");
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: GLM_UNREADABLE });
    expect(net).toHaveBeenCalledTimes(2);
  });

  it("model=glm asks OpenRouter directly with 0 credits and offers connect when not linked", async () => {
    rpc.mockResolvedValueOnce({ data: {}, error: null } as never);
    const unlinked = await askModel(session(), "glm", "agent", [{ role: "user", content: "hello" }], (c) => ({ c }));
    expect(unlinked.status).toBe(403);
    expect(await unlinked.json()).toMatchObject({ error: OPENROUTER_NEEDED, offer: "openrouter" });

    const sealed = seal(FAKE_OR_KEY);
    rpc.mockResolvedValueOnce({ data: { provider: "openrouter", key: sealed }, error: null } as never);
    net.mockResolvedValueOnce(jsonRes({ model: "z-ai/glm-5.3:free", choices: [{ finish_reason: "stop", message: { content: "<think>hmm</think>done" } }] }));

    const res = await askModel(session(), "glm", "agent", [{ role: "user", content: "hello" }], (c) => ({ c }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ c: "done" });
    const reqBody = JSON.parse(String(net.mock.calls[0]![1]!.body)) as { models: string[]; route: string };
    expect(reqBody.models).toEqual([...OPENROUTER_MODELS.text]);
    // OpenRouter answers 400 "'models' array must have 3 items or fewer" to a longer list.
    expect(reqBody.models.length).toBeLessThanOrEqual(3);
    expect(OPENROUTER_MODELS.vision.length).toBeLessThanOrEqual(3);
    expect(reqBody.route).toBe("fallback");
    expect((reqBody as { reasoning?: unknown }).reasoning).toEqual({ effort: "low" });
    expect(rpc.mock.calls.some((c) => c[0] === "ai_spent")).toBe(false);
  });

  it("automatically fails over to OpenRouter when monthly/daily Claude credits are exhausted", async () => {
    const sealed = seal(FAKE_OR_KEY);
    rpc.mockImplementation(async (fn) => {
      if (fn === "ai_claim") return { data: { wait: 3600, why: "month" }, error: null };
      if (fn === "ai_key") return { data: { provider: "openrouter", key: sealed }, error: null };
      return { data: null, error: null };
    });
    net.mockResolvedValueOnce(jsonRes({ model: "z-ai/glm-5.3:free", choices: [{ finish_reason: "stop", message: { content: "from-glm" } }] }));

    const res = await askModel(session(), "sonnet", "agent", [{ role: "user", content: "hi" }], (c) => ({ c }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ c: "from-glm" });
    expect(String(net.mock.calls[0]![0])).toContain("openrouter.ai");
  });

  it("automatically fails over to OpenRouter when Claude API is down (503 / out of credit)", async () => {
    const sealed = seal(FAKE_OR_KEY);
    rpc.mockImplementation(async (fn) => {
      if (fn === "ai_claim") return { data: { wait: 0, claim: "c1" }, error: null };
      if (fn === "ai_key") return { data: { provider: "openrouter", key: sealed }, error: null };
      return { data: null, error: null };
    });
    net.mockImplementation(async (u) => {
      const url = String(u);
      if (url.includes("anthropic.com")) return jsonRes({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low" } }, 400);
      return jsonRes({ model: "z-ai/glm-5.3:free", choices: [{ finish_reason: "stop", message: { content: "saved-by-glm" } }] });
    });

    const res = await askModel(session(), "sonnet", "agent", [{ role: "user", content: "hi" }], (c) => ({ c }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ c: "saved-by-glm" });
    expect(rpc).toHaveBeenCalledWith("ai_release", { claim_id: "c1" });
    expect(rpc.mock.calls.some((c) => c[0] === "ai_spent")).toBe(false);
  });

  it("askVision uses OpenRouter vision stack for glm and forgets revoked keys on 401", async () => {
    const sealed = seal(FAKE_OR_KEY);
    rpc.mockResolvedValue({ data: { provider: "openrouter", key: sealed }, error: null } as never);
    net.mockResolvedValueOnce(jsonRes({ model: "nvidia/nemotron-3.5-super-vl:free", choices: [{ finish_reason: "stop", message: { content: "A clean curve." } }] }));

    const ok = await askVision(session(), "glm", "Look", "What?", [{ url: "data:image/png;base64,iVBORw0KGgo=" }], (c) => ({ c }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ c: "A clean curve." });
    const reqBody = JSON.parse(String(net.mock.calls[0]![1]!.body)) as { models: string[] };
    expect(reqBody.models).toEqual([...OPENROUTER_MODELS.vision]);

    // Revoked key on 401: forgets stored key and returns offer:"openrouter"
    net.mockResolvedValueOnce(jsonRes({ error: { message: "Invalid key" } }, 401));
    net.mockResolvedValueOnce(jsonRes({ error: { message: "Invalid key" } }, 401));
    const rev = await askModel(session(), "glm", "agent", [{ role: "user", content: "hi" }], (c) => ({ c }));
    expect(rev.status).toBe(401);
    expect(await rev.json()).toMatchObject({ error: OPENROUTER_REVOKED, offer: "openrouter" });
    expect(rpc).toHaveBeenCalledWith("set_ai_key", { provider: "openrouter", key: "", key_hash: "" });
  });
});
