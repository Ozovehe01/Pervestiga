// What the Assistant said and what it did are read in the order it happened, live and after a reload.
import { describe, expect, it } from "vitest";
import type { AgentAction, AgentState } from "@/lib/ai/agent";
import { didLine, inOrder, keptAnswer, toldInOrder } from "@/lib/ai/agent-answer";
import { assistantAnswer } from "@/lib/ai/assistant";

const did = (text: string): AgentAction => ({ text, tone: "ok" });
const steps = [
  { message: "", actions: [did("a")] },
  { message: "First.", actions: [did("b"), did("c")] },
  { message: "", actions: [did("d")] },
  { message: "Then.", actions: [did("e")] },
  { message: "Done.", actions: [] },
];
const read = (n: readonly string[], a: readonly AgentAction[]) => inOrder(n, a).map((x) => (typeof x === "string" ? x : x.map((y) => y.text).join("")));

describe("the order of a request", () => {
  it("words, then what followed them; the answer is left out once it is done", () => {
    const t = toldInOrder({ status: "done", steps } as AgentState);
    expect(read(t.narration, t.actions)).toEqual(["a", "First.", "bcd", "Then.", "e"]);
    const w = toldInOrder({ status: "stopped", steps } as AgentState);
    expect(read(w.narration, w.actions)).toEqual(["a", "First.", "bcd", "Then.", "e", "Done."]);
  });
  it("is kept with the turn, also when the first words were dropped", () => {
    const many = [...Array.from({ length: 20 }, (_, i) => ({ message: `w${i}`, actions: [did(`${i} `)] })), { message: "End.", actions: [] }];
    const kept = keptAnswer({ status: "done", steps: many } as AgentState, { at: "2026-01-01T00:00:00Z", undo: { added: [], changed: [], note: [] } }, "2026-01-01T00:00:09Z");
    const back = assistantAnswer.parse(JSON.parse(JSON.stringify(kept)));
    const log = back.kind === "prose" ? back.log! : null!;
    const out = read(log.narration, log.actions);
    expect(out[0]).toBe("0 1 2 3 4 5 6 7 ");
    expect(out.slice(1, 3)).toEqual(["w8", "8 "]);
    expect(out.at(-1)).toBe("19 ");
  });
  it("while it works nothing it said drops out", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ message: `w${i}`, actions: [did(`${i}`)] }));
    const t = toldInOrder({ status: "working", steps: many, doing: "", step: 20 } as AgentState);
    expect(read(t.narration, t.actions).slice(0, 3)).toEqual(["w0", "0", "w1"]);
  });
  it("what it did between its words reads as one line, with what failed", () => {
    const ran = (tone: AgentAction["tone"]): AgentAction => ({ text: "Look at the data · 2 s", tone, detail: { kind: "terminal", command: "ls", output: "", exit: tone === "fail" ? 1 : 0 } });
    expect(didLine([ran("ok"), ran("fail"), did("Changed fit.py · line 3"), did("Edited cell 2"), did("Read note Plan")])).toBe("Ran 2 commands · changed 1 file · 2 other steps · 1 failed");
    expect(didLine([did("Ran cell 1 · 2 s"), did("Ran cell 2 · 1 s"), did("Read data.csv")])).toBe("Ran 2 cells · read 1 file");
    expect(didLine([did("Checked Data library · 2 files"), did("Added cell 1 · Python")])).toBe("2 steps");
  });
  it("a turn kept before this reads as it did: its words, then what it did", () => {
    expect(read(["x", "y"], [did("1"), did("2")])).toEqual(["x", "y", "12"]);
  });
});
