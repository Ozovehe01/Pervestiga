// Asking before building, decided from what the user's message means (lib/ai/contract.ts, enforced
// in POST /api/agent): a small model reads the message first; new work comes back as a proposal and
// none of its calls are made; an approval or a specific instruction is done at once, whatever words
// it uses; a complaint doesn't start new work.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let rpcs: string[] = [];
const db = { rpc: async (name: string) => (rpcs.push(name), { data: name === "ai_claim" ? { wait: 0, why: null, claim: "c1" } : name === "ai_check" ? { wait: 0, why: null } : null, error: null }) };
vi.mock("@/lib/server/session", () => ({
  apiError: (kind: string, status: number) => new Response(JSON.stringify({ code: kind }), { status }),
  jsonError: (status: number, error: string) => new Response(JSON.stringify({ error }), { status }),
  requireSession: async () => ({ db }),
  readBody: async (request: Request, parse: (v: unknown) => { success: boolean; data?: unknown }) => parse(await request.json()).data,
}));
import { POST } from "@/app/api/agent/route";
import { PROPOSAL_ASK, PROPOSAL_HEAD } from "@/lib/ai/proposal";

const realFetch = globalThis.fetch;
const message = (content: unknown[]) =>
  new Response(JSON.stringify({ id: "msg", type: "message", role: "assistant", model: "m", content, stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });

let bodies: { system?: unknown; messages: { role: string; content: unknown }[] }[] = [];
function replies(...turns: unknown[][]) {
  let i = 0;
  globalThis.fetch = vi.fn(async (_u: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init!.body)));
    return message(turns[Math.min(i++, turns.length - 1)]!);
  }) as typeof fetch;
}
/** What the small model says the message means. */
const means = (intent: string, extra: Record<string, unknown> = {}) => [{ type: "text", text: JSON.stringify({ intent, confidence: 0.9, gpu: false, go: false, requirements: [], ...extra }) }];
const post = (request: string, history = { summary: "", turns: [] as unknown[] }) =>
  POST(new Request("https://x/api/agent", { method: "POST", body: JSON.stringify({ request, language: "python", title: "T", note: "", steps: [], history, live: true, transcript: [] }) }));

const PLANS = [
  { type: "text", text: "I'll build it." },
  { type: "tool_use", id: "toolu_p", name: "set_plan", input: { steps: ["Find data", "Build model"], done: 0 } },
  { type: "tool_use", id: "toolu_a", name: "run_cell", input: { cell: 1 } },
];
const PROPOSES = [{ type: "tool_use", id: "toolu_f", name: "finish", input: { answer: "Goal: X.\n\n1. Find data\n2. Build model\n\nWhich robot?\n\nBudget: GPU 30 min in total, longest run 20 min" } }];
const ASKED = { summary: "", turns: [{ task: "ask", request: "Let's build it", answer: { kind: "prose", text: `${PROPOSAL_HEAD}\n\nGoal: X.\n\n${PROPOSAL_ASK}`, proposal: true } }] };

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";
  bodies = [];
  rpcs = [];
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("the Assistant asks before it builds", () => {
  it("new work comes back as a proposal: no calls, with the budget and what the user asked for", async () => {
    replies(means("new_work", { requirements: [{ quote: "with stunning visuals", what: "figures of the results", kind: "deliverable", check: "figure", count: 1, hard: true }] }), PLANS, PROPOSES);
    const reply = await (await post("Let's build a real data backed prototype, with stunning visuals")).json();
    expect(reply.calls).toEqual([]);
    expect(reply.finished).toBe(true);
    expect(reply.proposal).toBe(true);
    expect(reply.message.startsWith(PROPOSAL_HEAD)).toBe(true);
    expect(reply.message).toContain("Which robot?");
    expect(reply.message).toContain("**Compute budget:** GPU up to 30 min in total, no run longer than 20 min.");
    expect(reply.message).toContain("figures of the results — “with stunning visuals”");
    expect(reply.message).not.toMatch(/^Budget:/m);
    expect(reply.message.endsWith(PROPOSAL_ASK)).toBe(true);
    // The message was read first, by the small model, with what it answers.
    expect(JSON.stringify(bodies[0])).toContain("THE USER'S MESSAGE NOW:");
    // The second ask answered every call of the first with "not run", and asked for the Budget line.
    const answer = bodies[2]!.messages.at(-1)!;
    expect((answer.content as { type: string; tool_use_id: string; content: string }[]).map((b) => [b.tool_use_id, b.content.startsWith("Not run"), b.content.includes("Budget: GPU")])).toEqual([
      ["toolu_p", true, true],
      ["toolu_a", true, true],
    ]);
  });

  it("new work that changes the note without a plan is proposed too", async () => {
    replies(means("new_work"), [{ type: "tool_use", id: "toolu_r", name: "run_cell", input: { cell: 3 } }], PROPOSES);
    const reply = await (await post("Let's build a real prototype with an actual dataset")).json();
    expect(reply.calls).toEqual([]);
    expect(reply.message).toContain("Which robot?");
  });

  it("a specific instruction is done straight away", async () => {
    replies(means("instruction"), [{ type: "tool_use", id: "toolu_r", name: "run_cell", input: { cell: 2 } }]);
    const reply = await (await post("run cell 2")).json();
    expect(reply.calls).toMatchObject([{ tool: "run_cell", cell: 2 }]);
    expect(bodies).toHaveLength(2);
    // Reading the message isn't one of the user's daily requests: only the step is counted.
    expect(rpcs.filter((n) => n === "ai_spent")).toHaveLength(1);
  });

  it("an instruction that plans steps is still done: 'Write up' is not re-proposed", async () => {
    replies(means("instruction", { requirements: [{ quote: "Write up", what: "a written report", kind: "deliverable", check: "report", count: 1, hard: true }] }), PLANS);
    const reply = await (await post("Write up")).json();
    expect(reply.proposal).toBeUndefined();
    expect(reply.calls).toMatchObject([{ tool: "run_cell", cell: 1 }]);
  });

  it("an approval in any words starts the work: 'Go, no more wasting my time pls'", async () => {
    replies(means("approve"), PLANS);
    const reply = await (await post("Go, no more wasting my time pls", ASKED)).json();
    expect(reply.plan).toEqual(["Find data", "Build model"]);
    expect(reply.calls).toMatchObject([{ tool: "run_cell", cell: 1 }]);
    expect(reply.proposal).toBeUndefined();
  });

  it("a question that only answers needs nothing more", async () => {
    replies(means("question"), [{ type: "tool_use", id: "toolu_f", name: "finish", input: { answer: "Cell 2 prints 4." } }]);
    const reply = await (await post("what does cell 2 show?")).json();
    expect(reply.message).toBe("Cell 2 prints 4.");
    expect(bodies).toHaveLength(2);
  });

  it("a complaint doesn't start new work: a change becomes a proposal, and the agent is told to check the user's list", async () => {
    replies(means("complaint"), [{ type: "tool_use", id: "toolu_r", name: "run_cell", input: { cell: 39 } }], PROPOSES);
    const reply = await (await post("In the end you didn't do what I asked")).json();
    expect(reply.calls).toEqual([]);
    expect(reply.proposal).toBe(true);
    expect(JSON.stringify(bodies[1]!.system)).toContain("The user is unhappy with the work. Don't start new experiments or runs.");
  });

  it("when the message can't be read, work that plans is proposed, never started", async () => {
    replies([{ type: "text", text: "not json" }], [{ type: "text", text: "still not" }], PLANS, PROPOSES);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const reply = await (await post("build a prototype")).json();
    expect(reply.calls).toEqual([]);
    expect(reply.proposal).toBe(true);
  });

  it("when the second ask fails, the user still gets a proposal, and nothing is made", async () => {
    let i = 0;
    globalThis.fetch = vi.fn(async () => {
      i++;
      if (i === 1) return message(means("new_work"));
      return i === 2 ? message(PLANS) : new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "x" } }), { status: 400 });
    }) as typeof fetch;
    const reply = await (await post("build a prototype")).json();
    expect(reply.calls).toEqual([]);
    expect(reply.message).toContain("I'll build it.");
  });

  it("GPU use: agreed when the message allows it, not otherwise", async () => {
    replies(means("instruction", { gpu: true }), [{ type: "tool_use", id: "toolu_f", name: "finish", input: { answer: "ok" } }]);
    expect((await (await post("train it on a GPU")).json()).gpuOk).toBe(true);
    replies(means("question"), [{ type: "tool_use", id: "toolu_f", name: "finish", input: { answer: "ok" } }]);
    expect((await (await post("what does cell 2 show?")).json()).gpuOk).toBe(false);
  });

  it("replace_note is held unless the request asks to change the note's text", async () => {
    const REPLACES = [{ type: "tool_use", id: "toolu_w", name: "replace_note", input: { find: "old words", replace: "new words" } }, { type: "tool_use", id: "toolu_r", name: "run_cell", input: { cell: 1 } }];
    replies(means("approve"), REPLACES, [{ type: "text", text: "NO" }]);
    const held = await (await post("go", ASKED)).json();
    expect(held.calls).toMatchObject([{ tool: "run_cell", cell: 1 }]);
    expect(held.ids).toEqual(["toolu_r"]);
    expect(held.problems.at(-1)).toMatch(/^Your replace_note wasn't made/);
    replies(means("instruction"), REPLACES, [{ type: "text", text: "YES" }]);
    const made = await (await post("shorten the intro of my note", ASKED)).json();
    expect(made.calls.map((c: { tool: string }) => c.tool)).toEqual(["replace_note", "run_cell"]);
  });
});

describe("the daily allowance fails closed", () => {
  it("when it can't be checked, nothing is asked", async () => {
    const { askModel, ALLOWANCE_UNCHECKED } = await import("@/lib/server/llm");
    globalThis.fetch = vi.fn() as typeof fetch;
    const broken = { db: { rpc: async () => ({ data: null, error: new Error("db down") }) } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await askModel(broken as never, "sonnet", "agent", [{ role: "user", content: "hi" }], (c) => c);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(ALLOWANCE_UNCHECKED);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
  it("a step that asks for the go and changes the note waits for the answer: its calls aren't made", async () => {
    replies(means("question"), [{ type: "text", text: "I'd add a baseline first. Shall I go ahead?" }, { type: "tool_use", id: "toolu_a", name: "run_cell", input: { cell: 1 } }], PROPOSES);
    const reply = await (await post("would a baseline help?")).json();
    expect(reply.calls).toEqual([]);
    expect(reply.proposal).toBe(true);
  });
  it("work the user agreed to doesn't ask for the go again while it runs", async () => {
    replies(means("approve"), [{ type: "text", text: "Running the baseline. Say **go** to start." }, { type: "tool_use", id: "toolu_a", name: "run_cell", input: { cell: 1 } }]);
    const reply = await (await post("go", ASKED)).json();
    expect(reply.calls).toHaveLength(1);
    expect(reply.message).toBe("Running the baseline.");
  });
  it("what is written while it works is read for what it allows (a GPU), and doesn't hold the work", async () => {
    const transcript = [{ role: "user", content: [{ type: "text", text: "Request: train it" }] }, { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "run_cell", input: { cell: 1 } }] }];
    const step = (said?: string[]) => POST(new Request("https://x/api/agent", { method: "POST", body: JSON.stringify({ request: "train it", language: "python", title: "T", note: "", steps: [], history: { summary: "", turns: [] }, live: true, transcript, results: [{ id: "t1", text: "ok" }], notes: [], ...(said ? { said } : {}) }) }));
    const RUN = [{ type: "tool_use", id: "toolu_a", name: "run_cell", input: { cell: 1 } }];
    replies(means("instruction", { gpu: true }), RUN);
    const reply = await (await step(["use a GPU for it"])).json();
    expect(reply.gpuOk).toBe(true);
    expect(reply.calls).toHaveLength(1);
    bodies = [];
    replies(RUN);
    expect((await (await step()).json()).gpuOk).toBeUndefined();
    expect(bodies).toHaveLength(1); // nothing written: no extra reading
  });
});
