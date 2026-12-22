"use client";
// The proposed fix as a minimal line diff: only changed lines and one line of
// context around them. Accept replaces the code; Reject drops the proposal.
import { diffHunks, lineDiff } from "@/lib/ai/fix";
import { cn } from "@/lib/ui/format";
import { Button, TextButton } from "../ui";

const MARK = { same: " ", del: "−", add: "+" } as const;

/** The lines that differ between two codes, each with one line around it. */
export function DiffLines({ before, after }: { before: string; after: string }) {
  return (
    <pre className="mt-2 font-mono text-[12.5px] leading-relaxed">
      {diffHunks(lineDiff(before, after)).map((h, i) =>
        h === null ? (
          <div key={i} className="text-faint">⋯</div>
        ) : (
          <div key={i} data-kind={h.kind} className={cn("flex", h.kind === "add" && "bg-tint text-fg", h.kind === "del" && "text-muted line-through decoration-faint", h.kind === "same" && "text-faint")}>
            <span aria-hidden className="w-9 shrink-0 select-none pr-2 text-right text-faint">{h.line}</span>
            <span aria-hidden className="w-4 shrink-0 select-none">{MARK[h.kind]}</span>
            <span className="whitespace-pre-wrap break-words">{h.text || " "}</span>
          </div>
        ),
      )}
    </pre>
  );
}

export function FixDiff({ before, after, summary, onAccept, onReject }: { before: string; after: string; summary: string; onAccept: () => void; onReject: () => void }) {
  const changes = before !== after;
  return (
    <section aria-label="Proposed fix" className="border-t border-line pt-2">
      {summary && <p className="text-sm text-muted">{summary}</p>}
      {changes ? <DiffLines before={before} after={after} /> : <p className="py-2 text-sm text-muted">No change suggested.</p>}
      <div className="mt-2 flex items-center gap-5">
        {changes && <Button onClick={onAccept}>Accept fix</Button>}
        <TextButton onClick={onReject}>{changes ? "Reject" : "Close"}</TextButton>
      </div>
    </section>
  );
}
