// The Assistant after the page is left (lib/server/agent-away.ts): the server goes on from the last
// kept step over the note as saved, runs cells on the server, passes itself on before its time is
// up, stops on Stop, pauses before the user's sign-in runs out. No AI is called: the steps are given.
import { describe, expect, it } from "vitest";
import type { AgentReply, AgentRequest } from "@/lib/ai/agent";
import { atIt, AWAY, jobState, type JobState } from "@/lib/ai/agent-job";
import { NO_HISTORY } from "@/lib/ai/assistant";
import { codeHash } from "@/lib/run/last-run";
import { driveAway, TOKEN_MARGIN_MS, type AwayDeps } from "@/lib/server/agent-away";
import { fakeDb } from "./fake-db";

const NOTE = "9f000000-0000-4000-8000-0000000000a1";
const ME = "9f000000-0000-4000-8000-0000000000a2";
const HOLDER = "9f000000-0000-4000-8000-0000000000a3";
const T0 = Date.parse("2026-12-22T10:00:00.000Z");

const kept = (): JobState => ({ request: "print one", voice: false, at: new Date(T0).toISOString(), undo: { added: [], changed: [], note: [] }, history: NO_HISTORY, mine: [], model: "sonnet", checkpoint: { step: 0, sent: [], shown: [] } as unknown as JobState["checkpoint"] });
const add: AgentReply = { message: "Adding and running.", calls: [{ tool: "add_cell", language: "python", code: "print(1)" }, { tool: "run_cell", cell: 1 }], done: false, ids: ["a", "b"] };
const end: AgentReply = { message: "It printed 1.", calls: [], done: true, finished: true };
const result = { stdout: "1\n", stderr: "", exitCode: 0, ms: 900, outcome: "ok" };

/** A world with a clock that only moves when someone sleeps or a step is asked for. */
function world(replies: (AgentReply | (() => AgentReply))[], over: Partial<AwayDeps> & { stepMs?: number; runMs?: number; onCall?: (path: string, w: { now: number }) => void } = {}) {
  const clock = { now: T0 };
  const db = fakeDb({
    notes: [{ id: NOTE, title: "T", notes: "body", outcome: null, parent_id: null, deleted_at: null }],
    cells: [],
    assistant_jobs: [{ note_id: NOTE, holder: HOLDER, driver: "server", status: "working", state: kept(), shown: null, lease: null }],
    assistant_turns: [],
    server_runs: [],
    experiment_runs: [],
  }, { cells: { note_before: "", note_after: "", last_run: null } });
  const calls: string[] = [];
  const asked: AgentRequest[] = [];
  const passed: string[] = [];
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  const state = (r: Record<string, unknown>) => ({ id: r.id, status: r.status, startedAt: r.started_at, limitSec: r.limit_sec, ...(r.result ? { result: r.result } : {}) });
  const settle = (r: Record<string, unknown>) => {
    if (r.status === "running" && clock.now - Date.parse(r.started_at as string) >= (over.runMs ?? 5_000)) Object.assign(r, { status: "done", result });
    return r;
  };
  const deps: AwayDeps = {
    db: db as unknown as AwayDeps["db"],
    userId: ME,
    expiresAt: T0 + 3_600_000,
    now: () => clock.now,
    sleep: async (ms) => {
      await new Promise((r) => setTimeout(r, 0));
      clock.now += Math.min(ms, 1_000);
    },
    passOn: async (h) => (passed.push(h), true),
    call: async (path, init) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${path}`);
      over.onCall?.(`${method} ${path}`, clock);
      const body = init?.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      if (path === "/api/agent") {
        asked.push(body as unknown as AgentRequest);
        clock.now += over.stepMs ?? 2_000;
        const r = replies.shift() ?? end;
        return json(typeof r === "function" ? r() : r);
      }
      if (path === "/api/runs") {
        const row = { id: `run-${db.tables.server_runs!.length + 1}`, cell_id: body.cellId, status: "running", started_at: new Date(clock.now).toISOString(), limit_sec: 3600, notice: null, result: null, error: null, meta: { codeHash: codeHash(body.code as string) } };
        db.tables.server_runs!.push(row);
        return json(state(row));
      }
      const row = db.tables.server_runs!.find((r) => path === `/api/runs/${r.id as string}`);
      if (row && method === "DELETE") return json(state(Object.assign(row, { status: "stopped" })));
      return row ? json(state(settle(row))) : json({ error: "no" }, 404);
    },
    ...over,
  };
  const go = () => driveAway(deps, NOTE, HOLDER, jobState(db.tables.assistant_jobs![0]!.state)!);
  return { db, calls, asked, passed, clock, go, job: () => db.tables.assistant_jobs![0] };
}

describe("the Assistant goes on after the page is left", () => {
  it("does the work in the saved note, keeps the run and the turn, and takes the job away", async () => {
    const w = world([add, end]);
    expect(await w.go()).toBe("ended");
    const cell = w.db.tables.cells![0]! as { content: string; last_run: { outcome: string; stdout: string; code_hash: string } };
    expect(cell.content).toContain("print(1)");
    expect(cell.last_run).toMatchObject({ outcome: "ok", stdout: "1\n", code_hash: codeHash(cell.content) });
    expect(w.db.tables.server_runs![0]!.result).toBeNull(); // saved, so its stored copy is let go
    expect(w.db.rpcs.map((r) => r.fn)).toEqual(["keep_run_code"]);
    expect(w.db.tables.assistant_turns).toHaveLength(1);
    expect(w.db.tables.assistant_turns![0]).toMatchObject({ note_id: NOTE, task: "ask", request: "print one" });
    expect(w.job()).toBeUndefined();
  });

  it("writes its cell's notes in the saved cell", async () => {
    const note = (side: "before" | "after", text: string) => ({ tool: "write_cell_note" as const, cell: 1, side, text });
    const w = world([{ ...add, calls: [add.calls[0]!, note("before", "Prints one."), ...add.calls.slice(1)] }, { ...add, calls: [note("after", "It printed 1.")] }, end]);
    expect(await w.go()).toBe("ended");
    expect(w.asked).toHaveLength(3);
    expect(w.db.tables.cells![0]).toMatchObject({ note_before: "Prints one.", note_after: "It printed 1." });
  });

  it("reads what was written just before the page was left, once, and keeps it with the turn", async () => {
    const w = world([add, end]);
    (w.job()!.state as JobState).waiting = ["and say what it means"];
    expect(await w.go()).toBe("ended");
    expect(w.asked[1]!.said).toEqual(["and say what it means"]);
    expect(w.asked[1]!.request).toBe("print one\n\nand say what it means");
    expect(w.asked.filter((a) => a.said?.length)).toHaveLength(1);
    expect(w.db.tables.assistant_turns![0]).toMatchObject({ request: "print one\n\nand say what it means" });
  });

  it("goes on with it in the same request when it was finishing as the page was left", async () => {
    const w = world([end, end]);
    (w.job()!.state as JobState).waiting = ["and plot it"];
    expect(await w.go()).toBe("ended");
    expect(w.asked).toHaveLength(2);
    expect(w.asked[1]!.said).toEqual(["and plot it"]);
    expect(w.db.tables.assistant_turns).toHaveLength(1);
  });

  it("passes itself on before its time is up, and the next one goes on with the same run, not another", async () => {
    // The run takes longer than one function lives.
    const w = world([add, end], { runMs: 400_000 });
    expect(await w.go()).toBe("pass");
    expect(w.passed).toEqual([HOLDER]);
    expect(w.db.tables.assistant_turns).toHaveLength(0);
    expect((w.job()!.state as JobState).passes).toBe(1);
    // The run took most of this one's time too: the cell's missing notes are asked for, once, by the next.
    expect(await w.go()).toBe("pass");
    expect(await w.go()).toBe("ended");
    expect(w.asked.filter((a) => JSON.stringify(a).includes("Before you finish: cell 1"))).toHaveLength(1);
    expect(w.calls.filter((c) => c === "POST /api/runs")).toHaveLength(1);
    expect(w.db.tables.cells).toHaveLength(1);
    expect(w.db.tables.cells![0]!.last_run).toMatchObject({ outcome: "ok" });
  });

  it("starts no new step late in its time: passes on instead", async () => {
    const w = world([{ ...add, calls: [{ tool: "write_note", after: "", text: "Line." }] }, end], { stepMs: 130_000 });
    expect(await w.go()).toBe("pass");
    expect(w.asked).toHaveLength(1);
    expect(w.db.tables.notes![0]!.notes).toContain("Line.");
    expect(await w.go()).toBe("ended");
    expect((w.db.tables.notes![0]!.notes as string).match(/Line\./g)).toHaveLength(1);
  });

  it("pauses, kept whole, before the user's sign-in runs out", async () => {
    const w = world([add, end], { expiresAt: T0 + TOKEN_MARGIN_MS + 1_000 });
    expect(await w.go()).toBe("pause");
    expect(w.job()).toMatchObject({ status: "paused" });
    expect(jobState(w.job()!.state)).not.toBeNull();
    expect(w.db.tables.assistant_turns).toHaveLength(0);
  });

  it("Stop ends the run and the request, and what it did is kept with its Undo", async () => {
    const w = world([add, end], { runMs: 3_000_000, onCall: (p) => void (p.startsWith("GET /api/runs/") && (w.job()!.status = "stopping")) });
    expect(await w.go()).toBe("stop");
    expect(w.calls.some((c) => c.startsWith("DELETE /api/runs/"))).toBe(true);
    expect(w.db.tables.assistant_turns).toHaveLength(1);
    expect(w.job()).toBeUndefined();
  });

  it("claimed back by the page: it stops there and writes nothing more", async () => {
    const w = world([add, end], { runMs: 3_000_000, onCall: (p) => void (p.startsWith("GET /api/runs/") && (w.job()!.holder = "someone-else")) });
    expect(await w.go()).toBe("lost");
    expect(w.job()).toMatchObject({ holder: "someone-else", status: "working" });
    expect(w.calls.some((c) => c.startsWith("DELETE"))).toBe(false); // the run goes on
    expect(w.db.tables.assistant_turns).toHaveLength(0);
  });

  it("passed on too often, or with no one to take it, it pauses", async () => {
    const w = world([add, end], { runMs: 400_000, passOn: async () => false });
    expect(await w.go()).toBe("pause");
    expect(w.job()).toMatchObject({ status: "paused" });
  });
});

describe("a kept request", () => {
  it("is read back whole or not at all, with an AI model that exists", () => {
    expect(jobState({ ...kept(), model: "gone" })?.model).toBe("sonnet");
    expect(jobState({ ...kept(), checkpoint: null })).toBeNull();
    expect(jobState(null)).toBeNull();
  });
  it("is the server's only while its word holds", () => {
    const job = { driver: "server", status: "working", lease: new Date(T0 + AWAY.leaseMs).toISOString() } as const;
    expect(atIt(job, T0)).toBe(true);
    expect(atIt(job, T0 + AWAY.leaseMs + 1)).toBe(false);
    expect(atIt({ ...job, status: "paused" }, T0)).toBe(false);
    expect(atIt({ ...job, driver: "page" }, T0)).toBe(false);
  });
});
