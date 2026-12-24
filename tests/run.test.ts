import { describe, expect, it } from "vitest";
import { applyEdits, offsetOf } from "@/lib/run/ruff-fix";

describe("ruff fix edits", () => {
  it("converts row/column to offsets", () => {
    expect(offsetOf("ab\ncd", { row: 2, column: 2 })).toBe(4);
  });
  it("applies non-overlapping edits from the end", () => {
    const text = "import os\nimport sys\nprint(sys.argv)\n";
    const out = applyEdits(text, [{ content: "", location: { row: 1, column: 1 }, end_location: { row: 2, column: 1 } }]);
    expect(out).toBe("import sys\nprint(sys.argv)\n");
  });
  it("skips an edit overlapping one already applied", () => {
    const out = applyEdits("abcdef", [
      { content: "X", location: { row: 1, column: 2 }, end_location: { row: 1, column: 5 } },
      { content: "Y", location: { row: 1, column: 4 }, end_location: { row: 1, column: 6 } },
    ]);
    expect(out).toBe("abcYf");
  });
});
