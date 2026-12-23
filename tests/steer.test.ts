// Writing to the Assistant while it works (lib/ai/steer.ts, runAgent's steer): read between calls,
// nothing planned before it is made first, a call cut short on request, and never lost.
import { describe, expect, it } from "vitest";
import { agentRequest, loopGuard, runAgent, type AgentCell, type AgentCheckpoint, type AgentNote, type AgentReply, type AgentRequest } from "@/lib/ai/agent";
import { NO_HISTORY } from "@/lib/ai/assistant";
import { asksGo, CUT_SHORT, NOT_MADE, wholeRequest, withoutGo, wroteNote, type Steer } from "@/lib/ai/steer";
import { loudness } from "@/lib/ui/use-speech";

const end: AgentReply = { message: "Done.", calls: [], done: true, finished: true };
const write = (text: string): AgentReply["calls"][number] => ({ tool: "write_note", text, after: "" });

function world(replies: (() => AgentReply)[], over: Partial<Steer> = {}) {
  const queue: string[] = [];
  const asked: AgentRequest[] = [];
  const points: AgentCheckpoint[] = [];
  let body = "";
  let onWrite = () => {};
  const note = { read: async () => ({ title: "T", body, cells: [] as AgentCell[], outcome: null }), setBody: async (t: string) => ((body = t), onWrite()) } as unknown as AgentNote;
  const steer: Steer = { waiting: () => queue.length > 0, take: () => queue.splice(0), ...over };
  const run = () =>
    runAgent("write three lines", note, async (b) => (asked.push(structuredClone(b)), (replies.shift() ?? (() => end))()), () => {}, { added: [], changed: [], note: [] }, new AbortController().signal, NO_HISTORY, new Set(), { steer, onCheckpoint: (c) => points.push(structuredClone(c)) });
  return { note, queue, asked, points, run, body: () => body, whenWritten: (f: () => void) => (onWrite = f) };
}

describe("a message written while it works", () => {
  it("is read before the next call: the rest of the step isn't made", async () => {
    const w = world([() => ({ message: "Writing.", calls: [write("one"), write("two"), write("three")], done: false })]);
    w.whenWritten(() => w.queue.length === 0 && w.asked.length === 1 && w.queue.push("only one line, please"));
    const final = await w.run();
    expect(final.status).toBe("done");
    expect(w.body()).toContain("one");
    expect(w.body()).not.toContain("two");
    const second = JSON.stringify(w.asked[1]);
    expect(second).toContain(JSON.stringify(NOT_MADE).slice(1, -1));
    expect(second).toContain("only one line, please");
    expect(w.asked[1]!.said).toEqual(["only one line, please"]);
    expect(w.asked[1]!.request).toBe("write three lines\n\nonly one line, please");
    expect(w.points.at(-1)!.said).toEqual(["only one line, please"]);
    expect(agentRequest.safeParse(w.asked[1]).success).toBe(true);
  });
  it("goes with a live step as a note, once", async () => {
    const turns = [{ role: "user", content: [{ type: "text", text: "q" }] }, { role: "assistant", content: [{ type: "tool_use", id: "a", name: "write_note", input: {} }] }] as never;
    const live = (text: string): AgentReply => ({ message: "", calls: [write(text)], ids: ["a"], done: false, turns } as AgentReply);
    const w = world([() => live("one"), () => live("two")]);
    w.whenWritten(() => w.asked.length === 1 && w.queue.push("make it short"));
    await w.run();
    expect(w.asked[1]!.live).toBe(true);
    expect(w.asked[1]!.notes).toEqual([wroteNote("make it short")]);
    expect(w.asked[2]!.notes).toEqual([]);
    expect(w.asked[2]!.said).toBeUndefined();
  });
  it("written while it thinks, none of the calls it then asks for is made", async () => {
    const w = world([() => (w.queue.push("stop, use R"), { message: "", calls: [write("one")], done: false })]);
    await w.run();
    expect(w.body()).toBe("");
    expect(w.asked[1]!.request).toContain("stop, use R");
  });
  it("not read before it finished, it is left for the next request; the server goes on with it here", async () => {
    const page = world([() => (page.queue.push("and plot it"), end)]);
    await page.run();
    expect(page.queue).toEqual(["and plot it"]);
    expect(page.asked).toHaveLength(1);
    const server = world([() => (server.queue.push("and plot it"), end)], { goOn: true });
    const final = await server.run();
    expect(server.queue).toEqual([]);
    expect(server.asked).toHaveLength(2);
    expect(final.steps.map((s) => s.message)).toEqual(["Done.", "Done."]);
  });
  it("a proposal waits for its answer: the message isn't read into it", async () => {
    const w = world([() => (w.queue.push("go"), { ...end, proposal: true })], { goOn: true });
    await w.run();
    expect(w.queue).toEqual(["go"]);
  });
  it("read now: the call being made is cut short and says so", async () => {
    let cut: AbortController | null = null;
    const w = world([() => ({ message: "", calls: [{ tool: "try_code", language: "python", code: "print(1)" } as never], done: false })], {
      call: (c) => {
        cut = c;
        if (c) setTimeout(() => (w.queue.push("now"), c.abort()), 5);
      },
    });
    w.note.scratch = (async (_l: string, _c: string, _w: string, signal: AbortSignal) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))))) as never;
    const final = await w.run();
    expect(final.status).toBe("done");
    expect(JSON.stringify(w.asked[1])).toContain(CUT_SHORT);
    expect(final.steps[0]!.actions[0]).toMatchObject({ tone: "plain", text: expect.stringMatching(/interrupted$/) });
    expect(cut).toBeNull();
  });
  it("a change to the note isn't offered to be cut: Undo must know of it", async () => {
    const seen: unknown[] = [];
    const w = world([() => ({ message: "", calls: [write("one")], done: false })], { call: (c) => c && seen.push(c) });
    await w.run();
    expect(seen).toEqual([]);
  });
  it("an edit that wasn't made can be made later without reading as going in circles", () => {
    const edit = { tool: "edit_cell", cell: 1, code: "x = 1" } as const;
    const g = loopGuard();
    expect(g.before([edit])).toBeNull();
    g.unmade([edit]);
    expect(g.before([edit])).toBeNull();
    expect(g.before([edit])).toMatch(/set back/);
  });
});

describe("what was asked, with what was added", () => {
  it("fits a kept turn, and keeps the newest words", () => {
    expect(wholeRequest("a")).toBe("a");
    expect(wholeRequest("a", ["b", "c"])).toBe("a\n\nb\n\nc");
    for (const [first, later] of [[2000, 300], [2000, 2000], [50, 2000], [1990, 9]] as const) {
      const t = wholeRequest("a".repeat(first), [`${"b".repeat(later - 1)}!`]);
      expect(t.length).toBeLessThanOrEqual(2000);
      expect(t.startsWith("a")).toBe(true);
      expect(t.endsWith("!")).toBe(true);
    }
  });
});

describe("asking for the go", () => {
  it("is known in the ways it is put, and not in ordinary words", () => {
    for (const t of ["Say **go** to start, or tell me what to change.", "Shall I go ahead?", "Do you want me to run it on a GPU?", "I'm waiting for your go."]) expect(asksGo(t), t).toBe(true);
    for (const t of ["Running cell 2 to see how far the loss goes.", "The results say the model starts to overfit.", "You can start from cell 3.", "Which dataset should it use?"]) expect(asksGo(t), t).toBe(false);
  });
  it("is taken out of a step that is already doing the work", () => {
    expect(withoutGo("I'll load the data and plot it. Say **go** to start.")).toBe("I'll load the data and plot it.");
    expect(withoutGo("Loading v1.2 of the data.\n\n1. Load\n2. Plot\n\nShall I go ahead?")).toBe("Loading v1.2 of the data.\n\n1. Load\n2. Plot");
    expect(withoutGo("Say go to start.")).toBe("");
  });
});

it("the voice pattern's level: silence is flat, speech moves it, nothing goes past full", () => {
  expect(loudness([])).toBe(0);
  expect(loudness(new Float32Array(512))).toBe(0);
  expect(loudness([0.1, -0.1])).toBeCloseTo(0.6);
  expect(loudness([1, -1])).toBe(1);
});
