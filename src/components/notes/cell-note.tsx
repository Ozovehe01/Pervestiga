"use client";
// A code cell's "Note before run" / "Note after run" in the editor. Empty: one compact 48px
// "+ label" row, so a note without cell notes looks as it always did; tapping it opens the same
// live editor as the body, and leaving it empty collapses it again. useCellNotes saves it (autosave,
// like the body) and takes in what the Assistant writes there (write_cell_note).
import { useEffect, useRef, useState } from "react";
import { useAutosave } from "@/lib/ui/autosave";
import { CELL_NOTE_LABELS, cellNoteName, isCellNoteEmpty, type CellNoteSide } from "@/lib/notes/cell-notes";
import { saveCellNotes } from "@/lib/data";
import type { NoteRef } from "@/lib/notes/links";
import type { Cell } from "@/lib/notes/schemas";
import { cn } from "@/lib/ui/format";
import { LiveTextBlock } from "./live-text-block";
import { CELL_NOTE_CLASS, CellNoteText } from "./note-parts";
import { TextButton } from "../ui";

/** Both cell notes of one cell, autosaved together; `flush` saves now (before the cell is removed). */
export function useCellNotes(cell: Pick<Cell, "id" | "note_id" | "note_before" | "note_after">) {
  const [before, setBefore] = useState(cell.note_before);
  const [after, setAfter] = useState(cell.note_after);
  /** What this editor last sent to be saved, side by side with what `cell` then comes back with. */
  const sent = useRef<{ note_before?: string; note_after?: string }>({});
  const { flush, took, asSaved } = useAutosave<{ note_before: string; note_after: string }>(
    { note_before: before, note_after: after },
    (v): Promise<void> => {
      // Only the side that changed is sent: what the Assistant writes in the other one meanwhile isn't undone.
      const old = asSaved();
      const changed = { ...(v.note_before !== old.note_before ? { note_before: v.note_before } : {}), ...(v.note_after !== old.note_after ? { note_after: v.note_after } : {}) };
      sent.current = { ...sent.current, ...changed };
      return saveCellNotes(cell, changed);
    },
    { baseline: { note_before: cell.note_before, note_after: cell.note_after } },
  );
  // Written from outside this editor (the Assistant, Undo, another device): taken in when the text here is
  // still the one it replaced; words typed since are never overwritten.
  const seen = useRef({ before: cell.note_before, after: cell.note_after });
  useEffect(() => {
    const was = seen.current;
    seen.current = { before: cell.note_before, after: cell.note_after };
    if (cell.note_before !== was.before && cell.note_before !== sent.current.note_before && before === was.before) setBefore(cell.note_before);
    if (cell.note_after !== was.after && cell.note_after !== sent.current.note_after && after === was.after) setAfter(cell.note_after);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a saved change is taken in, never typing
  }, [cell.note_before, cell.note_after]);
  // Known as saved only once it is the text here: told earlier, a save in between would write the old text back.
  useEffect(() => {
    if (before === cell.note_before) took({ note_before: before });
    if (after === cell.note_after) took({ note_after: after });
  }, [before, after, cell.note_before, cell.note_after, took]);
  return { before, setBefore, after, setAfter, flush };
}

interface Props {
  side: CellNoteSide;
  value: string;
  onChange: (value: string) => void;
  /** The cell's file name and position, for the accessible name. */
  filename: string;
  index: number;
  /** For [[link]] suggestions, as in the body. */
  notes: readonly NoteRef[];
  selfId: string;
  /** The note's Preview: rendered read-only. */
  preview?: boolean;
}

export function CellNote({ side, value, onChange, filename, index, notes, selfId, preview = false }: Props) {
  const label = CELL_NOTE_LABELS[side];
  const name = cellNoteName(side, filename, index);
  // Open while the user is in it, so erasing the text doesn't collapse it mid-edit.
  const [open, setOpen] = useState(false);

  if (preview) return <CellNoteText side={side} value={value} filename={filename} index={index} notes={notes} />;

  if (!open && isCellNoteEmpty(value)) {
    return (
      <TextButton onClick={() => setOpen(true)} aria-label={name} className="w-full justify-start">
        <span aria-hidden className="mr-1.5">+</span>
        {label}
      </TextButton>
    );
  }
  return (
    <section aria-label={name} className={cn(CELL_NOTE_CLASS, "min-h-12")} onFocus={() => setOpen(true)}>
      <p aria-hidden className="eyebrow pt-2">{label}</p>
      <LiveTextBlock
        value={value}
        onChange={onChange}
        notes={notes}
        selfId={selfId}
        label={label}
        name={name}
        autoFocus={open}
        // Leaving it empty collapses it back to the compact row.
        onBlur={() => setOpen(false)}
        // One line tall when short: the body's tap-to-type height (6rem) is for the body only.
        className="block w-full [&_.cm-content]:!min-h-0"
      />
    </section>
  );
}
