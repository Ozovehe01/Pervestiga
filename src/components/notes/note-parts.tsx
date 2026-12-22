// Pieces of the note screen shared by the editor (note-view.tsx) and the
// read-only preview (note-preview.tsx), so both look the same by construction.
import { cellNoteName, isCellNoteEmpty, type CellNoteSide } from "@/lib/notes/cell-notes";
import type { NoteRef } from "@/lib/notes/links";
import { Markdown } from "../ui/markdown";

/** The note title's type and spacing; the editor applies it to its textarea. */
/** A code cell's frame, in the note and in its read-only preview: a raised card. */
// Generous inner padding and a steady gap between its parts (note, header, code, output), so a
// cell reads as one calm block rather than a stack of controls.
export const CELL_FRAME = "mt-14 space-y-3 first:mt-4";
/** The cells together, with room at the left for the line that joins them (ui/conductor.tsx). */
export const CELLS_CLASS = "-ml-5 pl-8 lg:-ml-12 lg:pl-12";

export const NOTE_TITLE_CLASS = "mt-10 block w-full mighty text-[30px] leading-tight sm:text-[36px]";

/** The note's metadata rows (project, parent, outcome): small muted type. */
export const NOTE_META_ROW_CLASS = "flex items-center gap-4 text-xs text-muted";

/**
 * The note body as rendered (the editor's Preview, and read-only views).
 * `reserve` keeps the editor's tap-to-type height; read-only views turn it off.
 */
export function RenderedBody({ value, notes, reserve = true }: { value: string; notes?: readonly NoteRef[]; reserve?: boolean }) {
  return <div className={reserve ? "mt-8 min-h-24" : "mt-8"}>{value.trim() ? <Markdown notes={notes}>{value}</Markdown> : <p className="text-faint">Nothing written.</p>}</div>;
}

/** A cell note's spacing, editing or read-only. */
export const CELL_NOTE_CLASS = "block w-full py-2";

/**
 * A cell's "Note before run" / "Note after run" read-only (the editor's Preview, the landing):
 * rendered like the body, named with its label and the cell. An empty one renders nothing.
 */
export function CellNoteText({ side, value, filename, index, notes }: { side: CellNoteSide; value: string; filename: string; index: number; notes?: readonly NoteRef[] }) {
  if (isCellNoteEmpty(value)) return null;
  return (
    <section aria-label={cellNoteName(side, filename, index)} className={CELL_NOTE_CLASS}>
      <p aria-hidden className="eyebrow mb-1">{side === "before" ? "Before run" : "After run"}</p>
      <Markdown notes={notes}>{value}</Markdown>
    </section>
  );
}
