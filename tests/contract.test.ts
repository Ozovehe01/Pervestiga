// The Assistant's contract (lib/ai/contract.ts, lib/server/contract.ts, lib/server/run-prep.ts):
// reading the user's message, the decision it leads to, the budget a proposal carries, the finalize
// gate's checks of the note, and the run server's budget. The replays use the shape of a real
// multi-day session (a blood-pressure model comparison) where the old gate failed.
import { describe, expect, it, vi } from "vitest";
import { budgetIn, contractLines, contractSection, decide, escalation, gateFeedback, mechanicalChecks, noteFacts, readIntent, refereeContract, startEvidence, MAX_SENDBACKS, REPORT_MIN_WORDS, type Intent, type Proposal, type Reading, type Requirement } from "@/lib/ai/contract";

const proposal = (over: Partial<Proposal> = {}): Proposal => ({ id: "p1", plan: "Plan", gpu_minutes: 0, run_max_minutes: 45, status: "pending", sendbacks: 0, decided_at: null, created_at: "2026-12-12T09:20:00Z", ...over });
const reading = (intent: Intent, over: Partial<Reading> = {}): Reading => ({ intent, confidence: 0.9, gpu: false, go: false, requirements: [], ...over });
const req = (over: Partial<Requirement>): Requirement => ({ id: "r", quote: "q", what: "w", kind: "deliverable", check_kind: "other", min_count: 1, hard: true, status: "open", evidence: null, ...over });

describe("reading the user's message", () => {
  it("reads the small model's JSON, with each requirement in the user's own words", () => {
    const r = readIntent('Here: {"intent":"approve","confidence":0.95,"gpu":true,"go":false,"requirements":[{"quote":"include stunning visuals","what":"figures","kind":"deliverable","check":"figure","count":3,"hard":true},{"quote":"","what":"dropped"}]}');
    expect(r).toEqual({ intent: "approve", confidence: 0.95, gpu: true, go: false, requirements: [{ quote: "include stunning visuals", what: "figures", kind: "deliverable", check: "figure", count: 3, hard: true }] });
  });
  it("can't be read: null (the route then holds the request), never a guess", () => {
    expect(readIntent("approve")).toBeNull();
    expect(readIntent('{"intent":"maybe"}')).toBeNull();
    expect(readIntent("{bad json")).toBeNull();
  });
  it("clamps what it's given", () => {
    const r = readIntent('{"intent":"new_work","confidence":7,"requirements":[{"quote":"a","what":"b","check":"weird","count":900}]}')!;
    expect(r.confidence).toBe(1);
    expect(r.requirements[0]).toMatchObject({ check: "other", count: 50, kind: "deliverable", hard: true });
  });
});

describe("what the server does with it", () => {
  it("an approval binds to the pending proposal by id; its GPU budget decides GPU use", () => {
    expect(decide(reading("approve"), proposal({ gpu_minutes: 30 }), null)).toEqual({ hold: "none", approve: "p1", gpuOk: true });
    expect(decide(reading("approve"), proposal(), null)).toEqual({ hold: "none", approve: "p1", gpuOk: false });
  });
  it("an approval with no proposal pending continues the approved plan", () => {
    expect(decide(reading("approve"), null, proposal({ status: "approved", gpu_minutes: 20 }))).toEqual({ hold: "none", gpuOk: true });
  });
  it("new work is proposed; new work the user says to start begins at once", () => {
    expect(decide(reading("new_work"), null, null).hold).toBe("block");
    expect(decide(reading("new_work", { go: true }), null, null)).toMatchObject({ hold: "none", startNow: true });
  });
  it("a change replaces the pending proposal; a rejection closes it and starts nothing", () => {
    expect(decide(reading("change"), proposal(), null)).toMatchObject({ hold: "block", close: { id: "p1", status: "superseded" } });
    expect(decide(reading("reject"), proposal(), null)).toMatchObject({ hold: "plan", close: { id: "p1", status: "rejected" }, gpuOk: false });
  });
  it("a complaint holds every change and tells the agent to check the user's list", () => {
    const d = decide(reading("complaint"), null, proposal({ status: "approved", gpu_minutes: 60 }));
    expect(d).toMatchObject({ hold: "block", gpuOk: false });
    expect(d.note).toMatch(/Don't start new experiments/);
  });
  it("unreadable: held (a plan is proposed; with a proposal pending, any change is)", () => {
    expect(decide(null, null, null).hold).toBe("plan");
    expect(decide(null, proposal(), null).hold).toBe("block");
  });

  // Replay: the user's 20 messages in the session, as read (hand-labelled). The old keyword gate
  // re-proposed 6 of them (3, 5, 10, 12, 16, 18) and met the last complaint with new work.
  const session: [string, Intent, boolean][] = [
    ["Hey", "chat", false],
    ["Find datasets…", "new_work", false],
    ["Yeah yeah proposal accepted…", "approve", true],
    ["Start, … the reports, include stunning visuals. Go", "approve", true],
    ["What's wrong. Also it's like it's timing out", "question", false],
    ["Go to start", "approve", true],
    ["Yo could you continue from the stop", "approve", false],
    ["Bypass and use the gpu", "instruction", false],
    ["Try GPU again", "instruction", false],
    ["Continue Ur work", "approve", true],
    ["Use GPU, and also train completely", "approve", false],
    ["GPU is raised u can continue from where you stopped", "approve", true],
    ["Go ahead, follow the referee review", "approve", true],
    ["Wtf are u doing since when", "complaint", false],
    ["What remain idiot", "question", false],
    ["Go, no more wasting my time pls", "approve", true],
    ["You must be mad to be keep me waiting…", "complaint", false],
    ["Write up", "instruction", true],
    ["Fuck you for asking", "approve", true],
    ["In the end you didn't do what I asked", "complaint", false],
  ];
  it("replayed: no approval or instruction is held, and complaints start no work", () => {
    for (const [said, intent, pending] of session) {
      const d = decide(reading(intent), pending ? proposal() : null, proposal({ id: "a", status: "approved" }));
      if (intent === "approve" || intent === "instruction") expect(d.hold, said).toBe("none");
      if (intent === "complaint") expect(d.hold, said).toBe("block");
      if (intent === "approve" && pending) expect(d.approve, said).toBe("p1");
    }
  });
});

describe("the budget a proposal carries", () => {
  it("reads its Budget line, clamped; without one, no GPU", () => {
    expect(budgetIn("…\nBudget: GPU 30 min in total, longest run 20 min")).toEqual({ gpu: 30, runMax: 20, said: true });
    expect(budgetIn("Budget: GPU 9000 min in total, longest run 90 min")).toEqual({ gpu: 600, runMax: 50, said: true });
    expect(budgetIn("no budget here")).toEqual({ gpu: 0, runMax: 45, said: false });
  });
  it("shows the user the budget and what they asked for, under the proposal", () => {
    const s = contractLines({ gpu: 0, runMax: 45 }, [{ what: "a written report", quote: "the reports", hard: true }, { what: "stunning", quote: "stunning", hard: false }]);
    expect(s).toContain("no GPU (CPU only)");
    expect(s).toContain("1. a written report — “the reports”");
    expect(s).not.toContain("stunning");
  });
  it("shows the agent the list it can't edit, and the budget with what's used", () => {
    const s = contractSection([req({ what: "a written report", quote: "the reports", evidence: startEvidence(10) })], proposal({ status: "approved", gpu_minutes: 60 }), 41.6);
    expect(s).toContain('1. [open] a written report — the user\'s words: "the reports"');
    expect(s).not.toContain("start:");
    expect(s).toContain("GPU 60 min in total, 42 used");
    expect(contractSection([], null, null)).toBe("");
  });
});

describe("the finalize gate's checks: the note itself, not the agent's account", () => {
  const cells = [
    { position: 0, last_run: { outputs: { items: [{ kind: "table" }] } } },
    { position: 4, last_run: { outputs: { items: [{ kind: "image" }, { kind: "image" }, { kind: "chart" }] } }, note_after: "Two short words" },
    { position: 5, last_run: null },
  ];
  const reqs = [
    req({ id: "fig", what: "figures comparing the models", check_kind: "figure", min_count: 3 }),
    req({ id: "rep", what: "a written report", check_kind: "report", evidence: startEvidence(5) }),
    req({ id: "ans", what: "say which model performs best", check_kind: "answer" }),
    req({ id: "opt", what: "stunning", check_kind: "figure", hard: false }),
  ];
  it("counts figures and written words in the note", () => {
    expect(noteFacts("Intro words here.", cells)).toEqual({ figures: 3, figureCells: [5], reportWords: 6 });
  });
  it("final state: figures and a report there; the answer is the Referee's to judge", () => {
    const facts = { figures: 4, figureCells: [36], reportWords: 337 };
    expect(mechanicalChecks(reqs, facts).map((c) => [c.id, c.pass])).toEqual([["fig", true], ["rep", true], ["ans", null]]);
  });
  it("mutants are rejected: report deleted, report empty, figures missing", () => {
    expect(mechanicalChecks(reqs, { figures: 4, figureCells: [36], reportWords: 5 }).find((c) => c.id === "rep")!.pass).toBe(false);
    expect(mechanicalChecks(reqs, { figures: 4, figureCells: [36], reportWords: 5 + REPORT_MIN_WORDS - 1 }).find((c) => c.id === "rep")!.pass).toBe(false);
    expect(mechanicalChecks(reqs, { figures: 0, figureCells: [], reportWords: 400 }).find((c) => c.id === "fig")!.pass).toBe(false);
  });
  it("the user's own text in the note isn't a report: only words added since the item was set count", () => {
    expect(mechanicalChecks([req({ check_kind: "report", evidence: startEvidence(500) })], { figures: 0, figureCells: [], reportWords: 600 })[0]!.pass).toBe(false);
  });
  it("met items aren't checked again", () => {
    expect(mechanicalChecks([req({ check_kind: "figure", status: "met" })], { figures: 0, figureCells: [], reportWords: 0 })).toEqual([]);
  });
  it("feedback names what's missing and forbids new experiments for it; escalation says what passed and what didn't", () => {
    const checks = mechanicalChecks(reqs, { figures: 0, figureCells: [], reportWords: 5 });
    const fb = gateFeedback(checks.filter((c) => c.pass === false), 1);
    expect(fb).toContain(`SERVER CHECK 1/${MAX_SENDBACKS}`);
    expect(fb).toContain("figures comparing the models");
    expect(fb).toContain("Don't start new experiments");
    const esc = escalation([...checks, { id: "x", what: "ok item", pass: true, why: "there" }], ["SBP still above target"]);
    expect(esc).toContain("✗ figures comparing the models");
    expect(esc).toContain("✓ ok item");
    expect(esc).toContain("SBP still above target");
  });
  it("the Referee is told the user's words are the bar, and a higher standard is the user's call", () => {
    const s = refereeContract(reqs, mechanicalChecks(reqs, { figures: 4, figureCells: [36], reportWords: 337 }));
    expect(s).toContain('say which model performs best — "q"');
    expect(s).toContain("checked by the server, present");
    expect(s).toMatch(/don't reject for it alone/);
  });
});

// The run server's budget, with the plan and its GPU minutes from the database mocked.
const budget = { proposal: proposal({ status: "approved", gpu_minutes: 15, run_max_minutes: 15, decided_at: "2026-12-13T05:46:29Z" }), used: 0 };
vi.mock("@/lib/server/contract", () => ({ runBudget: async () => budget }));
vi.mock("@/lib/server/session", () => ({
  apiError: (kind: string, status: number) => new Response(JSON.stringify({ code: kind }), { status }),
  jsonError: (status: number, error: string) => new Response(JSON.stringify({ error }), { status }),
  requireSession: async () => ({}),
  readBody: async () => ({}),
}));

describe("the run server holds the Assistant's runs to the approved plan", () => {
  const gpuRun = (timeoutSec: number) => ({ gpu: "T4", timeoutSec }) as never;
  it("caps a run at the plan's longest run, and a GPU run at the budget left", async () => {
    const { agentRunLimits } = await import("@/lib/server/run-prep");
    budget.used = 0;
    const a = (await agentRunLimits({} as never, "c", gpuRun(115 * 60), true)) as { directives: { timeoutSec: number }; notice: string };
    expect(a.directives.timeoutSec).toBe(15 * 60);
    expect(a.notice).toContain("Time limit: 15 min");
    budget.used = 10.8;
    const b = (await agentRunLimits({} as never, "c", gpuRun(50 * 60), true)) as { directives: { timeoutSec: number } };
    expect(b.directives.timeoutSec).toBe(Math.floor(4.2 * 60));
  });
  it("refuses a GPU run once the budget is used, saying how to ask for more", async () => {
    const { agentRunLimits } = await import("@/lib/server/run-prep");
    budget.used = 14.5;
    const r = (await agentRunLimits({} as never, "c", gpuRun(95 * 60), true)) as Response;
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/GPU budget of the approved plan is used \(15 of 15 min\).*Budget line/);
  });

  // Replay: the GPU runs after the user approved "finish the open experiment, then write the
  // comparison" (13 Dec), with the budget such a plan asks for (15 min, runs up to 15 min). The old
  // server let all of them run: 121.7 GPU min, runs allowed up to 95 and 115 min.
  it("replayed: the out-of-plan GPU runs are cut short or refused", async () => {
    const { agentRunLimits } = await import("@/lib/server/run-prep");
    const runs = [
      { cell: 28, asked: 55, took: 10.8 },
      { cell: 31, asked: 50, took: 8.4 },
      { cell: 32, asked: 95, took: 50.0 },
      { cell: 35, asked: 95, took: 27.1 },
      { cell: 38, asked: 115, took: 0.5 },
      { cell: 38, asked: 115, took: 24.9 },
    ];
    let used = 0;
    const out: string[] = [];
    for (const r of runs) {
      budget.used = used;
      const h = await agentRunLimits({} as never, "c", gpuRun(r.asked * 60), true);
      if (h instanceof Response) {
        out.push(`${r.cell}: refused`);
        continue;
      }
      const ran = Math.min(r.took, h.directives.timeoutSec / 60);
      used += ran;
      out.push(`${r.cell}: ${ran.toFixed(1)}`);
    }
    expect(out).toEqual(["28: 10.8", "31: 4.2", "32: refused", "35: refused", "38: refused", "38: refused"]);
    expect(used).toBeCloseTo(15, 1);
  });
  it("without a plan, the GPU still needs the user's OK for the request, and runs stay under the platform limit", async () => {
    const { agentRunLimits } = await import("@/lib/server/run-prep");
    const mod = await import("@/lib/server/contract");
    vi.spyOn(mod, "runBudget").mockResolvedValue(null);
    expect(((await agentRunLimits({} as never, "c", gpuRun(600), false)) as Response).status).toBe(409);
    const ok = (await agentRunLimits({} as never, "c", gpuRun(3600), true)) as { directives: { timeoutSec: number } };
    expect(ok.directives.timeoutSec).toBe(45 * 60);
  });
});
