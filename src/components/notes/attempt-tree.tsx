"use client";
// Attempts: the experiment this note belongs to, as a tree. Each attempt is one change to the note it
// came from; its row says which change, and its score against that note's. New attempt asks for the
// one change first and writes it at the top of the copy, where it can be edited like any text.
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { FAMILY_SHOWN, useAttemptFacts } from "@/lib/data/attempts";
import { changeOf, codeChange, family, higherIsBetter, metricsOf, scoreOf } from "@/lib/notes/attempts";
import type { NoteIndexItem } from "@/lib/notes/schemas";
import { formatLogged } from "@/lib/run/logged";
import { cn, displayTitle } from "@/lib/ui/format";
import { userMessage } from "@/lib/ui/user-message";
import { Button, FIELD, Notice, Segmented, TextButton } from "../ui";

/** Room for the indent on a phone: deeper attempts line up at this depth. */
const DEEPEST = 6;

export function AttemptTree({ noteId, notes, onStart }: { noteId: string; notes: readonly NoteIndexItem[]; onStart: (change: string) => Promise<void> }) {
  const tree = useMemo(() => family(noteId, notes).slice(0, FAMILY_SHOWN), [noteId, notes]);
  const { data: facts } = useAttemptFacts(tree.map((b) => b.note.id));
  const [picked, setPicked] = useState<string | null>(null);
  const metrics = useMemo(() => (facts ? metricsOf(facts.runs) : []), [facts]);
  const metric = picked && metrics.includes(picked) ? picked : (metrics[0] ?? null);

  const dialog = useRef<HTMLDialogElement>(null);
  const [change, setChange] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function start() {
    setStarting(true);
    setError(null);
    try {
      await onStart(change);
    } catch (e) {
      setError(userMessage(e, "new_attempt"));
      setStarting(false);
    }
  }

  return (
    <section aria-label="Attempts" className="mt-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xs text-muted">Attempts</h2>
        {tree.length > 1 && metrics.length > 1 && <Segmented label="Score" value={metric} options={metrics.slice(0, 6).map((m) => ({ value: m, label: m }))} onChange={setPicked} />}
      </div>
      {tree.length > 1 && (
        <ul className="mt-1">
          {tree.map(({ note, depth }) => {
            const from = note.derived_from;
            const said = facts ? changeOf(facts.bodies.get(note.id) ?? "") : "";
            const code = facts && from && facts.bodies.has(from) ? codeChange(facts.cells.get(from) ?? [], facts.cells.get(note.id) ?? []) : "";
            const score = facts && metric ? scoreOf(note.id, facts.runs, metric) : null;
            const before = facts && metric && from ? scoreOf(from, facts.runs, metric) : null;
            const by = score !== null && before !== null ? score - before : null;
            const up = metric ? higherIsBetter(metric) : null;
            const here = note.id === noteId;
            return (
              <li key={note.id} className="border-b border-line last:border-0" style={{ paddingLeft: `${Math.min(depth, DEEPEST) * 16}px` }}>
                <div className={cn("flex items-start justify-between gap-4 py-3", depth > 0 && "border-l border-line pl-3")}>
                  <div className="min-w-0">
                    {here ? <span aria-current="page" className="block truncate font-medium">{displayTitle(note.title)}</span> : <Link href={`/n/${note.id}`} className="block truncate underline-offset-4 hover:underline">{displayTitle(note.title)}</Link>}
                    {(said || code || (depth === 0 && facts)) && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{depth === 0 && !said ? "The first version" : [said, code].filter(Boolean).join(" · ")}</span>}
                  </div>
                  {score !== null && (
                    <span className="shrink-0 text-right font-mono text-[13px] tabular-nums">
                      <span className="block">{formatLogged(score)}</span>
                      {by !== null && (
                        <span className={cn("block text-[11px]", by === 0 || up === null ? "text-faint" : by > 0 === up ? "text-ok" : "text-fail")}>
                          {by === 0 ? "same" : `${by > 0 ? "+" : "−"}${formatLogged(Math.abs(by))}`}
                          {by !== 0 && up !== null && <span className="sr-only">{by > 0 === up ? " better" : " worse"}</span>}
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className={cn(tree.length > 1 && "border-t border-line")}>
        <TextButton onClick={() => dialog.current?.showModal()}>New attempt</TextButton>
      </div>
      <dialog ref={dialog} aria-labelledby="attempt-title" onClick={(e) => e.target === dialog.current && dialog.current.close()} className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-line bg-bg p-0 text-fg shadow-float backdrop:bg-black/60">
        <form onSubmit={(e) => (e.preventDefault(), void start())} className="p-5">
          <h2 id="attempt-title" className="font-display text-[22px] leading-tight">New attempt</h2>
          <p className="mt-1 text-sm text-muted">A copy of this note where you change one thing, so the score tells you what that change did.</p>
          <label className="mt-4 block text-xs text-muted" htmlFor="attempt-change">The one change you’ll try</label>
          <input id="attempt-change" value={change} onChange={(e) => setChange(e.target.value)} maxLength={300} autoComplete="off" placeholder="Add dropout 0.3" className={FIELD} />
          {error && <Notice className="mt-3">{error}</Notice>}
          <div className="mt-5 flex justify-end gap-2">
            <TextButton onClick={() => dialog.current?.close()} className="px-3">Cancel</TextButton>
            <Button type="submit" size="sm" loading={starting}>Start</Button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
