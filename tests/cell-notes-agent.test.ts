// The Assistant writes its cells' "Note before run" and "Note after run": made, asked for when missing, undone,
// and never over the user's own words.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_TOOLS, CELL_NOTES_RULE, NOTE_AFTER_AGAIN, NOTE_AFTER_DUE, agentMessages, agentRequest, cellsWithoutNotes, hasChanges, keptChanges, makeCall, readNativeReply, runAgent, toolsFor, undoAgent, undoFromKept, type AgentCell, type AgentNote, type AgentRequest, type AgentReply, type AgentUndo, rulesFor } from "@/lib/ai/agent";
import { agentChanges, noteContext } from "@/lib/ai/assistant";
import { agentCells } from "@/lib/ai/agent";
import { codeHash } from "@/lib/run/last-run";

const base = { request: "go", language: "python", title: "T", note: "n", steps: [] };
const fresh = (): AgentUndo => ({ added: [], changed: [], note: [] });
const cell = (id: string, content = "print(1)", before = "", after = ""): AgentCell => ({ id, language: "python", content, last_run: null, note_before: before, note_after: after });

function noteOf(cells: AgentCell[]): AgentNote & { cells: AgentCell[] } {
  let n = 0;
  return {
    cells,
    read: async () => ({ title: "T", body: "", cells: cells.map((c) => ({ ...c })) }),
    add: async (language, code) => (cells.push({ ...cell(`new${++n}`, code), language }), `new${n}`),
    setCode: async (id, code) => void (cells.find((c) => c.id === id)!.content = code),
    run: async (id) => {
      const c = cells.find((x) => x.id === id)!;
      c.last_run = { outcome: "ok", stdout: "acc 0.9\n", stderr: "", error_line: null, line: null, ms: 10, where: "browser", code_hash: codeHash(c.content), ran_at: "2026-12-22T00:00:00.000Z" } as AgentCell["last_run"];
    },
    remove: async (id) => void cells.splice(cells.findIndex((c) => c.id === id), 1),
    setBody: async () => {},
    setCellNote: async (id, side, text) => void (cells.find((c) => c.id === id)![side === "before" ? "note_before" : "note_after"] = text),
  };
}
const write = (n: number, side: "before" | "after", text: string) => ({ tool: "write_cell_note" as const, cell: n, side, text });

describe("the Assistant's cell notes", () => {
  it("are offered, with their rule, only to an app that can write them", () => {
    expect(toolsFor(agentRequest.parse(base))).toHaveLength(AGENT_TOOLS.length);
    const asked = agentRequest.parse({ ...base, cellNotes: true });
    expect(toolsFor(asked).at(-1)!.function.name).toBe("write_cell_note");
    expect(agentMessages(asked)[0]!.content).toContain(CELL_NOTES_RULE);
    expect(agentMessages(agentRequest.parse(base))[0]!.content).not.toContain(CELL_NOTES_RULE);
    // What the live conversation is told too (the route's own system prompt).
    expect(rulesFor(asked)).toContain(CELL_NOTES_RULE);
    expect(readFileSync("src/app/api/agent/route.ts", "utf8")).toContain("rulesFor(input)");
  });

  it("are read from Claude's own tool call", () => {
    const r = readNativeReply("python", "", [{ id: "a", type: "function", function: { name: "write_cell_note", arguments: JSON.stringify({ cell: 1, side: "before", text: " Expect 0.9. " }) } }]);
    expect(r.calls).toEqual([write(1, "before", "Expect 0.9.")]);
  });

  it("go around the cell, and are in what the Assistant reads next", async () => {
    const note = noteOf([]);
    const undo = fresh();
    await makeCall({ tool: "add_cell", language: "python", code: "print('acc 0.9')" }, note, undo);
    expect((await makeCall(write(1, "before", "Baseline; expect about 0.8."), note, undo)).action.text).toBe("Documented cell 1 · Note before run");
    const run = await makeCall({ tool: "run_cell", cell: 1 }, note, undo);
    expect(run.result).toContain(NOTE_AFTER_DUE);
    await makeCall(write(1, "after", "0.9, better than expected."), note, undo);
    expect((await makeCall({ tool: "run_cell", cell: 1 }, note, undo)).result).toContain(NOTE_AFTER_AGAIN);
    const text = noteContext("", agentCells(note.cells)).text;
    expect(text).toContain("Note before run:\nBaseline; expect about 0.8.");
    expect(text).toContain("Note after run:\n0.9, better than expected.");
  });

  it("never replace the user's words: its text goes under them, and a second go replaces only its own", async () => {
    const note = noteOf([cell("u1", "print(1)", "", "Mine.")]);
    const undo = fresh();
    await makeCall(write(1, "after", "First."), note, undo);
    expect(note.cells[0]!.note_after).toBe("Mine.\n\nFirst.");
    await makeCall(write(1, "after", "Second."), note, undo);
    expect(note.cells[0]!.note_after).toBe("Mine.\n\nSecond.");
    expect((await makeCall(write(1, "after", "Mine."), noteOf([cell("u1", "x", "", "Mine.")]), fresh())).result).toContain("already says that");
    expect(hasChanges(undo)).toBe(true);
    // Undone after a reload too, from what was kept with the turn; what the user added since stays.
    note.cells[0]!.note_after += "\n\nAnd this.";
    const kept = undoFromKept(agentChanges.parse(JSON.parse(JSON.stringify(keptChanges(undo)))));
    await undoAgent(note, kept);
    expect(note.cells[0]!.note_after).toBe("Mine.\n\nAnd this.");
    expect(hasChanges(kept)).toBe(false);
  });

  it("missing ones are asked for once before the request ends", async () => {
    const note = noteOf([]);
    const bodies: AgentRequest[] = [];
    const replies: AgentReply[] = [
      { message: "Adding.", calls: [{ tool: "add_cell", language: "python", code: "print(1)" }, { tool: "run_cell", cell: 1 }], done: false },
      { message: "Done early.", calls: [], done: true, finished: true },
      { message: "Writing.", calls: [write(1, "before", "Prints one."), write(1, "after", "It printed one.")], done: false },
      { message: "Done.", calls: [], done: true, finished: true },
    ];
    const end = await runAgent("go", note, async (b) => (bodies.push(structuredClone(b)), replies.shift()!), () => {}, fresh(), new AbortController().signal);
    expect(bodies[0]!.cellNotes).toBe(true);
    expect(JSON.stringify(bodies[2])).toContain("cell 1 has no Note before run and no Note after run");
    expect(end.steps.map((s) => s.message)).not.toContain("Done early.");
    expect(note.cells[0]).toMatchObject({ note_before: "Prints one.", note_after: "It printed one." });
  });

  it("asks only about its own cells, and lets a request end when they stay missing", async () => {
    const ran = { ...cell("u1"), last_run: { outcome: "ok" } } as unknown as AgentCell;
    expect(cellsWithoutNotes([ran], { added: [] })).toBeNull();
    expect(cellsWithoutNotes([ran], { added: ["u1"] })).toContain("cell 1 has no Note before run and no Note after run");
    const note = noteOf([]);
    const done = { message: "Done.", calls: [], done: true, finished: true };
    const replies: AgentReply[] = [{ message: "Adding.", calls: [{ tool: "add_cell", language: "python", code: "print(1)" }, { tool: "run_cell", cell: 1 }], done: false }, done, done];
    const end = await runAgent("go", note, async () => replies.shift()!, () => {}, fresh(), new AbortController().signal);
    expect(end.status).toBe("done");
    expect(end.steps.at(-1)!.message).toBe("Done.");
    expect(replies).toHaveLength(0);
  });

  it("a page that can't write them is said so, not failed silently", async () => {
    const { setCellNote: _no, ...plain } = noteOf([cell("u1")]);
    expect((await makeCall(write(1, "before", "x"), plain, fresh())).action.tone).toBe("fail");
  });
});
