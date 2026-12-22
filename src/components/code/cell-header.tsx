// A code block's header row: file name and language on the left, actions
// (Run, Stop, ...) on the right. Shared by the editable block (cell-block.tsx)
// and the read-only one (note-preview.tsx). No hooks, so it renders on the server too.

export function CellHeader({ number, filename, language, actions }: { /** Its place in the note, from 1: what the Assistant, the runs and the messages call it. */ number: number; filename?: string; language: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex min-h-12 min-w-0 items-center gap-3 font-mono text-xs leading-[3rem] text-muted">
        <span className="shrink-0 tabular-nums text-faint">Cell {number}</span>
        {filename && <span className="min-w-0 truncate text-[15px] font-semibold text-fg">{filename}</span>}
        {language}
      </div>
      {actions}
    </div>
  );
}
