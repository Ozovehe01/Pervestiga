import { describe, expect, it } from "vitest";
import { changeOf, codeChange, family, higherIsBetter, metricsOf, scoreOf, withChange } from "@/lib/notes/attempts";
import { ATTEMPT_CASES as C } from "./fixtures/attempts";

const cells = (c: string[]) => c.map((content) => ({ content }));

describe("the experiment tree", () => {
  it.each(C.families)("lists the family of $id, each note before its attempts", ({ id, want }) => {
    expect(family(id, C.notes).map((b) => [b.note.id, b.depth])).toEqual(want);
  });
  it("survives notes that come from each other", () => {
    const loop = [{ ...C.notes[0]!, id: "p", derived_from: "q" }, { ...C.notes[0]!, id: "q", derived_from: "p" }];
    expect(family("p", loop).map((b) => b.note.id).sort()).toEqual(["p", "q"]);
  });
  it.each(C.changes)("puts the one change on top: $change", ({ body, change, want }) => expect(withChange(body, change)).toBe(want));
  it.each(C.said)("reads it back: $want", ({ body, want }) => expect(changeOf(body)).toBe(want));
  it.each(C.code)("says how the code differs: $want", ({ from, to, want }) => expect(codeChange(cells(from), cells(to))).toBe(want));
  it("scores each note by its newest finished run", () => {
    expect(metricsOf(C.runs)).toEqual(C.metrics);
    for (const s of C.scores) expect(scoreOf(s.id, C.runs, s.metric)).toBe(s.want);
  });
  it.each(C.higher)("knows if more is better: %s", (m, want) => expect(higherIsBetter(m)).toBe(want));
});
