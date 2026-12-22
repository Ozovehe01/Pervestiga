// What the Assistant said and what it did are read in the order it happened, live and after a reload.
import { describe, expect, it } from "vitest";
import type { AgentAction, AgentState } from "@/lib/ai/agent";
import { inOrder, keptAnswer, toldInOrder } from "@/lib/ai/agent-answer";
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
  it("a turn kept before this reads as it did: its words, then what it did", () => {
    expect(read(["x", "y"], [did("1"), did("2")])).toEqual(["x", "y", "12"]);
  });
});
