// A request left mid-way (the page closed, another note opened) is picked up again from its last step:
// the loop keeps where it is before every step, and goes on from there when the note is opened again.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codeHash } from "@/lib/run/last-run";
import { loopGuard, runAgent, type AgentCell, type AgentCheckpoint, type AgentNote, type AgentReply, type AgentRequest } from "@/lib/ai/agent";
import { dropRun, keepRun, keptRun, LEAVING, RESUME_HOURS } from "@/lib/ai/agent-resume";
import { NO_HISTORY } from "@/lib/ai/assistant";

const note = (): AgentNote => ({
  read: async () => ({ title: "T", body: "b", cells: [] }),
  add: async () => "x",
  setCode: async () => {},
  run: async () => {},
  remove: async () => {},
  setBody: async () => {},
  see: vi.fn(async () => {}),
});
const undo = () => ({ added: [], changed: [], note: [] });

describe("the loop keeps where it is, and goes on from there", () => {
  it("a checkpoint before every step; leaving stops it as stopped, not done", async () => {
    const points: AgentCheckpoint[] = [];
    const ctrl = new AbortController();
    const replies: AgentReply[] = [{ message: "Writing.", calls: [{ tool: "write_note", after: "", text: "Line one." }], done: false, plan: ["Write", "Check"] }];
    const ask = vi.fn(async (): Promise<AgentReply> => {
      const r = replies.shift();
      if (r) return r;
      ctrl.abort(LEAVING); // the page is left while it thinks
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    const final = await runAgent("write two lines", note(), ask, () => {}, undo(), ctrl.signal, NO_HISTORY, new Set(), { onCheckpoint: (c) => points.push(c) });
    expect(final.status).toBe("stopped");
    // One before each step, and one before each of a step's calls.
    expect(points.map((p) => [p.step, !!p.mid])).toEqual([[0, false], [0, true], [1, false]]);
    expect(points[2]!.sent).toHaveLength(1);
    expect(points[2]!.shown[0]!.actions[0]!.text).toContain("note");
    expect(points[2]!.plan?.steps).toEqual(["Write", "Check"]);
  });

  // A note whose cells and text are really kept, as the page's are.
  const real = () => {
    const cells: AgentCell[] = [];
    let body = "";
    const ran: string[] = [];
    const n: AgentNote = {
      read: async () => ({ title: "T", body, cells: cells.map((c) => ({ ...c })) }),
      add: async (language, content) => (cells.push({ id: `c${cells.length + 1}`, language, content, last_run: null, note_before: "", note_after: "" }), `c${cells.length}`),
      setCode: async (id, code) => void (cells.find((c) => c.id === id)!.content = code),
      run: async (id) => {
        ran.push(id);
        const c = cells.find((x) => x.id === id)!;
        c.last_run = { outcome: "ok", stdout: "1\n", stderr: "", error_line: null, line: null, ms: 5, where: "server", code_hash: codeHash(c.content), ran_at: "2026-12-22T00:00:00.000Z" };
      },
      remove: async () => {},
      setBody: async (t) => void (body = t),
    };
    return { n, cells, ran, body: () => body };
  };
  const two: AgentReply = { message: "Adding and running.", calls: [{ tool: "add_cell", language: "python", code: "print(1)" }, { tool: "run_cell", cell: 1 }], done: false, ids: ["a", "b"] };
  const end: AgentReply = { message: "It printed 1.", calls: [], done: true, finished: true };

  it("left while a cell runs: the step isn't asked for again, the cell isn't added twice, and only the run is made again", async () => {
    const page = real();
    const ctrl = new AbortController();
    const points: AgentCheckpoint[] = [];
    const u = undo();
    const first = { ...page.n, run: async () => ctrl.abort(LEAVING) };
    const left = await runAgent("print 1", first, async () => two, () => {}, u, ctrl.signal, NO_HISTORY, new Set(), { onCheckpoint: (c) => points.push(structuredClone(c)) });
    expect(left.status).toBe("stopped");
    const at = points.at(-1)!;
    expect(at.mid?.results).toEqual(["Added cell 1 (Python)."]); // the run cut short left no result
    const ask = vi.fn(async (_b: AgentRequest) => end);
    const final = await runAgent("print 1", page.n, ask, () => {}, u, new AbortController().signal, NO_HISTORY, new Set(), { resume: JSON.parse(JSON.stringify(at)) as AgentCheckpoint });
    expect(final.status).toBe("done");
    expect(page.cells).toHaveLength(1);
    expect(page.ran).toEqual(["c1"]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]![0].steps[0]!.results).toHaveLength(2);
    expect(final.steps[0]!.actions.map((a) => a.text)).toEqual(["Added cell 1 · Python", expect.stringContaining("Ran cell 1")]);
  });

  it("left while a cell was being written, or just after text went in: taken as made, not made twice", async () => {
    const page = real();
    await page.n.add("python", ""); // the user's own empty cell stays theirs
    const mid = { reply: two, results: [], actions: [], loopWhy: null, cells: ["c1"] };
    await page.n.add("python", "print(");
    const u = undo();
    const base = { step: 0, sent: [], shown: [], checks: 0, nudges: 0 };
    await runAgent("print 1", page.n, async () => end, () => {}, u, new AbortController().signal, NO_HISTORY, new Set(), { maxSteps: 3, resume: { ...base, mid } });
    expect(page.cells.map((c) => c.content)).toEqual(["", "print(1)"]);
    expect(u.added).toEqual(["c2"]);
    await page.n.setBody("Before.\n\nThe result is 1.");
    const write: AgentReply = { message: "", calls: [{ tool: "write_note", after: "", text: "The result is 1." }], done: false };
    await runAgent("write it", page.n, async () => end, () => {}, u, new AbortController().signal, NO_HISTORY, new Set(), { resume: { ...base, mid: { ...mid, reply: write } } });
    expect(page.body()).toBe("Before.\n\nThe result is 1.");
    expect(u.note).toHaveLength(1);
  });

  it("still knows it was going in circles, after being picked up", () => {
    const g = loopGuard();
    const same = [{ tool: "run_cell" as const, cell: 1 }];
    expect(g.after(same, ["r"])).toBeNull();
    g.hits++;
    const again = loopGuard(JSON.parse(JSON.stringify(g.kept())) as ReturnType<typeof g.kept>);
    expect(again.hits).toBe(1);
    expect(again.after(same, ["r"])).toMatch(/same results again/);
  });

  it("picked up again: it goes on from that step with what it had done, without looking at figures again", async () => {
    const n = note();
    const resume: AgentCheckpoint = {
      step: 3,
      sent: [{ message: "Writing.", calls: [{ tool: "write_note", after: "", text: "Line one." }], results: ["Wrote it at the end of the note."] }],
      shown: [{ message: "Writing.", actions: [{ text: "Wrote in the note", tone: "plain" }] }],
      checks: 1,
      nudges: 0,
      plan: { steps: ["Write", "Check"], done: 1 },
    };
    const bodies: AgentRequest[] = [];
    const states: string[] = [];
    const ask = vi.fn(async (body: AgentRequest): Promise<AgentReply> => (bodies.push(body), { message: "Both lines are in.", calls: [], done: true, finished: true }));
    const final = await runAgent("write two lines", n, ask, (s) => void (s.status === "working" && states.push(s.doing)), undo(), new AbortController().signal, NO_HISTORY, new Set(), { resume });
    expect(final.status).toBe("done");
    expect(states[0]).toBe("Picking up where it left off…");
    expect(bodies[0]!.steps).toHaveLength(1);
    expect(bodies[0]!.steps[0]!.results[0]).toBe("Wrote it at the end of the note.");
    expect(final.steps.map((s) => s.message)).toEqual(["Writing.", "Both lines are in."]);
    expect(n.see).not.toHaveBeenCalled();
  });
});

describe("kept on this device", () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] });
  });
  afterEach(() => vi.unstubAllGlobals());

  const kept = { request: "r", voice: false, at: "2026-11-20T10:00:00.000Z", undo: undo(), history: NO_HISTORY, mine: ["c1"], checkpoint: { step: 2, sent: [], shown: [], checks: 0, nudges: 0 } };

  it("reads back what was kept, per note, until it's dropped", () => {
    const t = new Date("2026-11-20T10:00:00.000Z");
    keepRun("n1", kept, t);
    expect(keptRun("n1", t)).toMatchObject({ v: 1, request: "r", mine: ["c1"], checkpoint: { step: 2 } });
    expect(keptRun("n2", t)).toBeNull();
    dropRun("n1");
    expect(keptRun("n1", t)).toBeNull();
  });

  it("a request older than RESUME_HOURS, or a broken record, is let go", () => {
    const t = new Date("2026-11-20T10:00:00.000Z");
    keepRun("n1", kept, t);
    expect(keptRun("n1", new Date(t.getTime() + RESUME_HOURS * 3_600_000 + 1))).toBeNull();
    expect(store["pv-agent-run:n1"]).toBeUndefined();
    store["pv-agent-run:n2"] = "{not json";
    expect(keptRun("n2", t)).toBeNull();
  });

  it("no storage (private mode): nothing kept, nothing thrown", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } });
    expect(() => keepRun("n1", kept)).not.toThrow();
    expect(keptRun("n1")).toBeNull();
    expect(() => dropRun("n1")).not.toThrow();
  });
});
