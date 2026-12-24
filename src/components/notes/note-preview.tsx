// A note shown read-only, on the site's own columns: its title as a page's, what is known of it at the
// left, and from the fifth column on the note itself: the rendered body, the code block header, highlighted code,
// the saved output panel and its figures, tables and charts, and each cell's notes
// ("Note before run" above, "Note after run" below its output; empty ones show nothing). No inputs, no Run, no
// data access; it renders on the server, so it ships no editor or runtime code.
// Each cell's outputs come from its own `outputs`. Tables show all their rows.
import { LANGUAGES } from "@/lib/code/languages";
import { OUTCOME_LABEL } from "@/lib/notes/outcome";
import { fromLastRun } from "@/lib/run/last-run";
import type { Note, Cell } from "@/lib/notes/schemas";
import { cn } from "@/lib/ui/format";
import { FoldedCode } from "../code/folded-code";
import { PAGE_COLUMNS } from "../app/page-frame";
import { CellNoteText, RenderedBody, CELL_FRAME } from "./note-parts";
import { RunOutput } from "../outputs/run-output";
import { RunOutputs } from "../outputs/run-outputs";
import { edgeOf } from "@/lib/run/edge";
import { CellEdge } from "../code/cell-edge";
import { CellHeader } from "../code/cell-header";
import { CopyCode } from "../code/copy-code";
import { StaticCode } from "../code/static-code";

// Cell notes are optional, so a note without them needs no empty fields.
type PreviewCell = Pick<Cell, "id" | "filename" | "language" | "content" | "last_run"> & Partial<Pick<Cell, "note_before" | "note_after">>;
type Outputs = { urls: Readonly<Record<string, string>>; hrefs: readonly string[] | null };

export function NotePreview({
  note,
  cells,
  outputs = [],
  showCode = true,
  facts = [],
  children,
}: {
  note: Pick<Note, "title" | "notes" | "outcome">;
  cells: readonly PreviewCell[];
  outputs?: readonly Outputs[];
  /** False for a note shared with its results only: each cell shows its notes and what it made, not its code. */
  showCode?: boolean;
  /** What else is known of the note, above its outcome: who shared it, when it changed. */
  facts?: readonly { what: string; is: string }[];
  /** What follows the note, in its column. */
  children?: React.ReactNode;
}) {
  const known = [...facts, ...(note.outcome ? [{ what: "Outcome", is: OUTCOME_LABEL[note.outcome] }] : [])];
  return (
    <>
      <h1 className="mighty max-w-[24ch] break-words pt-8 text-[min(9.5vw,38px)] leading-none lg:pt-14 lg:text-[clamp(44px,3.9vw,56px)]">{note.title}</h1>
      <div className={PAGE_COLUMNS}>
        <div className="lg:col-span-4">
          {known.length > 0 && (
            <dl data-part={note.outcome ? "outcome" : undefined} className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-[14px] leading-relaxed lg:sticky lg:top-8">
              {known.map((k) => (
                <div key={k.what} className="contents">
                  <dt className="text-muted">{k.what}</dt>
                  <dd>{k.is}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="min-w-0 max-w-[50rem] lg:col-span-8">
          <div data-part="question">
            <RenderedBody value={note.notes} />
          </div>
          <section aria-label="Code" className="mt-14">
            {cells.map((s, i) => (
              <CellView key={s.id} cell={s} index={i} outputs={outputs[i] ?? NO_OUTPUTS} showCode={showCode} />
            ))}
          </section>
          {children}
        </div>
      </div>
    </>
  );
}

const NO_OUTPUTS: Outputs = { urls: {}, hrefs: null };

function CellView({ cell, index, outputs, showCode }: { cell: PreviewCell; index: number; outputs: Outputs; showCode: boolean }) {
  const label = LANGUAGES.find((l) => l.id === cell.language)?.label ?? cell.language;
  const run = cell.last_run ? fromLastRun(cell.last_run) : null;
  const manifest = cell.last_run?.outputs;
  return (
    <div className={cn(CELL_FRAME, "relative")} data-cell={index}>
      <CellEdge state={edgeOf(cell.last_run?.outcome)} />
      <div data-part="before">
        <CellNoteText side="before" value={cell.note_before ?? ""} filename={cell.filename} index={index} />
      </div>
      <div data-part="code">
        <CellHeader number={index + 1} filename={cell.filename} language={<span className="-ml-1 px-1">{label}</span>} actions={showCode && cell.content.trim() ? <CopyCode code={cell.content} name={cell.filename.trim() || `Code ${index + 1}`} /> : undefined} />
        {showCode ? (
          <FoldedCode code={cell.content}>
            <StaticCode code={cell.content} language={cell.language} label={`Code ${index + 1}`} />
          </FoldedCode>
        ) : (
          <p className="pb-2 text-[13px] text-muted">The author shared the results, not the code.</p>
        )}
      </div>
      {run && (
        <div data-part="run">
          <RunOutput chunks={run.chunks} status="" running={false} result={run.result} />
        </div>
      )}
      {manifest && (
        <div data-part="outputs">
          <RunOutputs manifest={manifest} urls={outputs.urls} hrefs={outputs.hrefs} tableRows={Number.POSITIVE_INFINITY} />
        </div>
      )}
      <div data-part="after">
        <CellNoteText side="after" value={cell.note_after ?? ""} filename={cell.filename} index={index} />
      </div>
    </div>
  );
}
