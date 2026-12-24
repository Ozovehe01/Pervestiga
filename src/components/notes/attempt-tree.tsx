// One attempt at an experiment, as the app's Attempts list draws it (used by the landing's tour).
import type { Outcome } from "@/lib/notes/outcome";
import { formatLogged } from "@/lib/run/logged";
import { cn } from "@/lib/ui/format";

/** Room for the indent on a phone: deeper attempts line up at this depth. */
const DEEPEST = 6;

/** One attempt: what was changed, and what it scored against the one it came from. Its branch says how it went. */
export function AttemptRow({ id, from, depth, title, said, outcome, score, by, up }: { id: string; from: string | null; depth: number; title: React.ReactNode; said: string; outcome: Outcome | null; score: number | null; /** Against the one it came from. */ by: number | null; /** Whether more is better, when that is known. */ up: boolean | null }) {
  const better = by === null || by === 0 || up === null ? null : by > 0 === up;
  return (
    <li data-row className="flex items-start justify-between gap-5 py-4" style={{ paddingLeft: Math.min(depth, DEEPEST) * 22 }}>
      <div data-knot={outcome === "success" ? "ok" : (outcome ?? (better === false ? "failed" : "none"))} data-id={id} data-from={from ?? undefined} className="min-w-0 leading-6">
        <span className="block truncate font-medium text-fg">{title}</span>
        {said && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{said}</span>}
      </div>
      {score !== null && (
        <span className="shrink-0 text-right tabular-nums">
          <span className={cn("mighty block text-[26px] leading-6 sm:text-[34px]", better === false && "text-muted")}>{formatLogged(score)}</span>
          {by !== null && (
            <span className={cn("mt-1.5 block font-mono text-xs", better === null ? "text-faint" : better ? "text-ok" : "text-fail")}>
              {by === 0 ? "same" : `${by > 0 ? "+" : "−"}${formatLogged(Math.abs(by))}`}
              {better !== null && <span className="sr-only">{better ? " better" : " worse"}</span>}
            </span>
          )}
        </span>
      )}
    </li>
  );
}
