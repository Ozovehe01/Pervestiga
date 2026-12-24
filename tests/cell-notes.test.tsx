// Cell notes ("Note before run" / "Note after run"): the collapse rule and labels from the shared
// cases, the schema cap, where the notes sit around a cell (editor and read-only), and that empty
// ones leave old notes looking as they did.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotePreview } from "@/components/notes/note-preview";
import { CellNoteText } from "@/components/notes/note-parts";
import { CELL_NOTE_LABELS, cellNoteName, isCellNoteEmpty, MAX_CELL_NOTE } from "@/lib/notes/cell-notes";
import { cellPatch } from "@/lib/notes/schemas";
import { CELL_NOTE_LABELS as SHARED_LABELS, COLLAPSE_CASES } from "./fixtures/cell-notes";

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

describe("collapse rule (cell_notes.json)", () => {
  it.each(COLLAPSE_CASES)("%j collapsed: %s", (text, collapsed) => {
    expect(isCellNoteEmpty(text)).toBe(collapsed);
  });
  it("uses the shared labels, exactly", () => {
    expect(CELL_NOTE_LABELS).toEqual(SHARED_LABELS);
    expect(CELL_NOTE_LABELS).toEqual({ before: "Note before run", after: "Note after run" });
  });
});

describe("accessible names", () => {
  it("name the label and the cell's file, else Code N like its editor", () => {
    expect(cellNoteName("before", "digits.py", 0)).toBe("Note before run, digits.py");
    expect(cellNoteName("after", "  ", 2)).toBe("Note after run, Code 3");
  });
});

describe("cellPatch", () => {
  it("takes cell notes up to the column's cap", () => {
    expect(cellPatch.safeParse({ note_before: "Hypothesis", note_after: "" }).success).toBe(true);
    expect(cellPatch.safeParse({ note_after: "a".repeat(MAX_CELL_NOTE) }).success).toBe(true);
    const over = cellPatch.safeParse({ note_before: "a".repeat(MAX_CELL_NOTE + 1) });
    expect(over.success).toBe(false);
    expect(over.error?.issues[0]?.message).toBe("Cell note is over 100k characters");
  });
  it("cap matches the migration's check constraint", () => {
    const sql = readFileSync(new URL("../supabase/migrations/20261106200000_cell_notes.sql", import.meta.url), "utf8");
    expect(sql).toContain(`char_length(note_before) <= ${MAX_CELL_NOTE}`);
    expect(sql).toContain(`char_length(note_after) <= ${MAX_CELL_NOTE}`);
  });
});

describe("read-only cell notes", () => {
  it("render nothing when empty or whitespace", () => {
    for (const v of ["", " \n\t"]) expect(renderToStaticMarkup(<CellNoteText side="before" value={v} filename="a.py" index={0} />)).toBe("");
  });
  it("render the text as Markdown, named with label and cell", () => {
    const html = renderToStaticMarkup(<CellNoteText side="after" value={"**Result** overfits"} filename="a.py" index={0} />);
    expect(html).toContain('aria-label="Note after run, a.py"');
    expect(html).toContain("<strong>Result</strong> overfits");
  });

  const cell = {
    id: "s1",
    filename: "train.py",
    language: "python",
    content: "print('hi')",
    last_run: { outcome: "ok", stdout: "hi\n", stderr: "", error_line: null, line: null, ms: 12, where: "browser", code_hash: "x", ran_at: "2026-11-06T18:00:00.000Z" },
  } as const;
  it("sit above the cell and below its output (preview)", () => {
    const html = renderToStaticMarkup(
      <NotePreview note={{ title: "T", notes: "Body", outcome: null }} cells={[{ ...cell, note_before: "Expect hi.", note_after: "Got hi." }]} />,
    );
    const at = (s: string) => html.indexOf(s);
    expect(at("Body")).toBeLessThan(at("Expect hi."));
    expect(at("Expect hi.")).toBeLessThan(at(">train.py<"));
    expect(at(">train.py<")).toBeLessThan(at('aria-label="Output"'));
    expect(at('aria-label="Output"')).toBeLessThan(at("Got hi."));
  });
  it("leave a note without them exactly as before (no rows, no labels)", () => {
    const without = renderToStaticMarkup(<NotePreview note={{ title: "T", notes: "Body", outcome: null }} cells={[cell]} />);
    const empty = renderToStaticMarkup(<NotePreview note={{ title: "T", notes: "Body", outcome: null }} cells={[{ ...cell, note_before: "", note_after: "  " }]} />);
    expect(empty).toBe(without);
    expect(without).not.toContain("Note before run");
  });
});

describe("who writes cell notes", () => {
  it("on the server only the Assistant's write_cell_note writes them", () => {
    const hits = execSync("grep -rlE 'note_(before|after)' src", { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" }).trim().split("\n").sort();
    // lib/ai/assistant.ts only reads them, into the note the Assistant is shown (assistant.test.ts checks it writes none).
    // lib/server/agent-away.ts saves what the Assistant writes with the app closed; lib/data/everything.ts reads them into the download of an account's notes.
    // lib/ai/agent.ts only names them in a type (the cells it reads).
    // app/s/[token]/page.tsx and lib/share/share.ts only read them, into the shared page (shared_note() returns them).
    // lib/ai/contract.ts and lib/server/contract.ts only read them, counting the words of the write-up (the finalize gate).
    expect(hits).toEqual(["src/app/s/[token]/page.tsx", "src/components/notes/note-preview.tsx", "src/lib/ai/agent.ts", "src/lib/ai/assistant.ts", "src/lib/ai/contract.ts", "src/lib/data/everything.ts", "src/lib/notes/cell-notes.ts", "src/lib/notes/schemas.ts", "src/lib/server/agent-away.ts", "src/lib/server/contract.ts", "src/lib/share/share.ts"]);
    expect(src("lib/run/server-result.ts")).not.toMatch(/note_|cell-note/);
    expect(src("lib/ai/agent.ts")).not.toMatch(/note_(before|after)\s*:/);
    expect(src("app/api/fix/route.ts")).not.toMatch(/note_|cell-note/);
    expect(src("app/s/[token]/page.tsx")).not.toMatch(/note_(before|after)\s*:\s*(?!c\.)/); // read (c.note_before), never set
  });
});
