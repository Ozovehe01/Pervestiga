// The pieces of a note shown read-only (note-preview.tsx).
import { cellNoteName, isCellNoteEmpty, type CellNoteSide } from "@/lib/notes/cell-notes";
import type { NoteRef } from "@/lib/notes/links";
import { Markdown } from "../ui/markdown";

/** A code cell: a steady gap between its parts (note, header, code, output), a wider one between cells, and its edge (code/cell-edge.tsx) from top to bottom. */
export const CELL_FRAME = "mt-14 space-y-3 first:mt-0";

/** The note's text, rendered. */
export function RenderedBody({ value }: { value: string }) {
  return value.trim() ? <Markdown>{value}</Markdown> : <p className="text-muted">Nothing written.</p>;
}

/** A cell's "Note before run" / "Note after run", rendered like the text, named with its label and the cell. An empty one renders nothing. */
export function CellNoteText({ side, value, filename, index, notes }: { side: CellNoteSide; value: string; filename: string; index: number; notes?: readonly NoteRef[] }) {
  if (isCellNoteEmpty(value)) return null;
  return (
    <section aria-label={cellNoteName(side, filename, index)} className="py-2">
      <p aria-hidden className="eyebrow mb-1">{side === "before" ? "Before run" : "After run"}</p>
      <Markdown notes={notes}>{value}</Markdown>
    </section>
  );
}
