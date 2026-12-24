// Work in progress: an arc. The shape only; its timing is in globals.css ("motion").
import { cn } from "@/lib/ui/format";

/** The same gap, crossed three different ways: no two sparks take the same path. */
const ARCS = ["M9.6 1 5.4 6.6l4.2 1.2L6.2 15", "M7 1l3.4 4.2-4 3 3.6 2.4L8 15", "M8.4 1 6 4.6 10.4 7 5.8 10.6 9.4 15"] as const;

/** Working right now: a spark that keeps crossing a gap. The words beside it say what is being done. */
export function Arc({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="bevel" className={cn("arc size-4 shrink-0", className)}>
      {ARCS.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
