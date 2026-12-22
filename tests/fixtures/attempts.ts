// Shared cases for the experiment tree (lib/notes/attempts.ts and the Android app's Attempts.kt).
const n = (id: string, derived_from: string | null, day: number) => ({ id, title: id, derived_from, created_at: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z` });
const run = (noteId: string, day: number, logged: Record<string, number | string>, outcome = "ok") => ({ noteId, ranAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`, outcome, logged });

export const ATTEMPT_CASES = {
  notes: [n("d", "b", 6), n("a", null, 1), n("c", "a", 5), n("b", "a", 2), n("x", "gone", 3), n("other", null, 4)],
  families: [
    { id: "d", want: [["a", 0], ["b", 1], ["d", 2], ["c", 1]] },
    { id: "x", want: [["x", 0]] },
    { id: "nope", want: [] },
  ] as { id: string; want: [string, number][] }[],
  changes: [
    { body: "", change: "Add dropout 0.3", want: "**Change:** Add dropout 0.3\n" },
    { body: "# Goal\ntext", change: " use  AdamW\nnow ", want: "**Change:** use AdamW now\n\n# Goal\ntext" },
    { body: "**Change:** old one\n\n# Goal", change: "new one", want: "**Change:** new one\n\n# Goal" },
    { body: "**Change:** old one\n\n# Goal", change: "", want: "# Goal" },
    { body: "# Goal", change: "", want: "# Goal" },
  ],
  said: [
    { body: "**Change:** Add dropout\n\nx", want: "Add dropout" },
    { body: "intro\n**Change:** later line", want: "later line" },
    { body: "Change: not marked", want: "" },
  ],
  code: [
    { from: ["a\nb", "c"], to: ["a\nB", "c"], want: "1 line changed in cell 1" },
    { from: ["a"], to: ["a", "x\ny"], want: "2 lines changed in cell 2" },
    { from: ["a", "b"], to: ["a"], want: "1 line changed in cell 2" },
    { from: ["a", "b", "c", "d"], to: ["1", "2", "3", "4"], want: "4 lines changed in 4 cells" },
    { from: ["a"], to: ["a"], want: "" },
    { from: [] as string[], to: [""], want: "" },
  ],
  runs: [run("a", 1, { lr: 0.1, val_acc: 0.8 }), run("a", 3, { lr: 0.1, val_acc: 0.9 }), run("a", 4, { val_acc: 0.1 }, "error"), run("b", 2, { lr: 0.2, note: "x" })],
  metrics: ["val_acc", "lr"],
  scores: [{ id: "a", metric: "val_acc", want: 0.9 }, { id: "b", metric: "val_acc", want: null }, { id: "b", metric: "lr", want: 0.2 }] as { id: string; metric: string; want: number | null }[],
  higher: [["val_acc", true], ["valLoss", false], ["test/RMSE", false], ["lr", null], ["F1 macro", true], ["terror_index", null]] as [string, boolean | null][],
};
