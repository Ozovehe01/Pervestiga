// A code block's header row: file name and language on the left, actions
// (Run, Stop, ...) on the right. Shared by the editable block (cell-block.tsx)
// and the read-only one (note-preview.tsx). No hooks, so it renders on the server too.

import type { KnotState } from "../ui/conductor";

export function CellHeader({ filename, knot, language, actions }: { filename?: string; /** How its last run went, for the line that joins the cells (ui/conductor.tsx). */ knot?: KnotState; language: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div data-knot={knot} className="flex min-h-12 min-w-0 items-center gap-3 font-mono text-xs leading-[3rem] text-muted">
        {filename && <span className="min-w-0 truncate text-[15px] font-semibold text-fg">{filename}</span>}
        {language}
      </div>
      {actions}
    </div>
  );
}
