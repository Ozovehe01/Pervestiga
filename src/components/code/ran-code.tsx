"use client";
// "Code that ran": every different code a cell ran, what putting one back would change, and Put it
// back. Opened from the cell's menu, or from a run in the Runs table (that run's code first).
import { useEffect, useRef, useState } from "react";
import { listRanCode, readRanCode, type RanCode } from "@/lib/data/run-code";
import { codeHash } from "@/lib/run/last-run";
import { cn, listDate } from "@/lib/ui/format";
import { userMessage } from "@/lib/ui/user-message";
import { Button, Notice, Spinner, TextButton } from "../ui";
import { DiffLines } from "./fix-diff";

const when = (iso: string) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `Today ${time}` : `${listDate(iso)}, ${time}`;
};

export function RanCodeDialog({ cellId, label, current, hash, onPutBack, onClose }: { cellId: string; label: string; current: string; hash?: string; onPutBack: (code: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<RanCode[] | null>(null);
  const [picked, setPicked] = useState<string | null>(hash ?? null);
  const [code, setCode] = useState<{ hash: string; text: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const nowHash = codeHash(current);

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let gone = false;
    listRanCode(cellId)
      .then((l) => {
        if (gone) return;
        setList(l);
        // The newest that isn't what the cell holds now: the one a person comes here for.
        setPicked((p) => p ?? (l.find((r) => r.hash !== nowHash) ?? l[0])?.hash ?? null);
      })
      .catch((e: unknown) => !gone && setError(userMessage(e, "load")));
    return () => {
      gone = true;
    };
    // The list is read when the dialog opens, and on Try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cellId, attempt]);
  useEffect(() => {
    if (!picked) return;
    let gone = false;
    readRanCode(cellId, picked)
      .then((text) => !gone && setCode({ hash: picked, text }))
      .catch((e: unknown) => !gone && setError(userMessage(e, "load")));
    return () => {
      gone = true;
    };
  }, [cellId, picked, attempt]);

  const shown = code && code.hash === picked ? code : null;
  const same = picked === nowHash;
  return (
    <dialog
      ref={dialog}
      aria-labelledby="ran-code-title"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
      className="m-auto max-h-[85dvh] w-[min(46rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-line bg-bg p-0 text-fg shadow-float backdrop:bg-black/60 open:flex"
    >
      <div className="px-5 pb-3 pt-5">
        <h2 id="ran-code-title" className="font-display text-[22px] leading-tight">Code that ran</h2>
        <p className="mt-1 text-sm text-muted">{label}. Each code it ran is kept, exactly as it ran.</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
        {error ? (
          <Notice actions={[{ label: "Try again", onClick: () => (setError(null), setAttempt((n) => n + 1)) }]}>{error}</Notice>
        ) : !list ? (
          <Spinner />
        ) : !list.length ? (
          <p className="text-sm text-muted">Nothing yet. The code of its next run is kept here.</p>
        ) : (
          <>
            <ul className="flex gap-1.5 overflow-x-auto pb-2" aria-label="Runs">
              {list.map((r) => (
                <li key={r.hash}>
                  <button type="button" aria-pressed={r.hash === picked} onClick={() => setPicked(r.hash)} className={cn("whitespace-nowrap rounded-lg border px-3 py-2 text-left text-[13px] leading-tight", r.hash === picked ? "border-fg text-fg" : "border-line text-muted hover:text-fg")}>
                    <span className="block tabular-nums">{when(r.lastRanAt)}</span>
                    <span className="block text-[11px] text-faint">{r.hash === nowHash ? "In the cell now" : r.runs === 1 ? "1 run" : `${r.runs} runs`}</span>
                  </button>
                </li>
              ))}
            </ul>
            {!shown ? (
              <Spinner className="mt-3" />
            ) : shown.text === null ? (
              <p className="mt-2 text-sm text-muted">The code of this run wasn’t kept: it ran before Pervestiga kept them.</p>
            ) : same ? (
              <pre className="mt-2 overflow-x-auto font-mono text-[12.5px] leading-relaxed text-fg/90">{shown.text}</pre>
            ) : (
              <>
                <p className="mt-2 text-xs text-muted">What putting it back changes in the cell:</p>
                <DiffLines before={current} after={shown.text} />
              </>
            )}
          </>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2">
        <TextButton onClick={() => dialog.current?.close()} className="px-3">Close</TextButton>
        {shown?.text != null && !same && (
          <Button size="sm" onClick={() => { onPutBack(shown.text!); dialog.current?.close(); }}>
            Put this code back
          </Button>
        )}
      </div>
    </dialog>
  );
}
