import { commandShown } from "@/lib/ai/github";
import { cn } from "@/lib/ui/format";
import { Arc } from "../ui";

/** One command the Assistant ran and what it printed, in its answer. `live`: still going. */
export function TerminalBlock({ command, output, exit, live }: { command: string; output: string; exit?: number | null; live?: boolean }) {
  return (
    <div className="border-l-2 border-line pl-3 font-mono text-xs leading-relaxed" data-live={live || undefined}>
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words text-fg">
          <span aria-hidden className={cn("select-none", live ? "text-run" : exit ? "text-fail" : "text-faint")}>❯ </span>
          {commandShown(command)}
        </pre>
        {live && <Arc className="mt-0.5 size-3.5 shrink-0" />}
        {!!exit && <span className="shrink-0 text-fail">failed ({exit})</span>}
      </div>
      {output.trim() && <pre className="mt-1 max-h-[320px] overflow-auto whitespace-pre-wrap break-words text-muted">{output.replace(/\s+$/, "")}</pre>}
    </div>
  );
}
