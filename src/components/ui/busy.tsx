// Work in progress. The shape only; its timing is in globals.css ("motion").
import { cn } from "@/lib/ui/format";

/** The hammer's cut, eight-sided: what elsewhere is a ring. */
const STUD = "M5.4 1.8h5.2l3.6 3.6v5.2l-3.6 3.6H5.4L1.8 10.6V5.4Z";

/** Working right now: a stretch of light goes round the stud. The words beside it say what is being done. */
export function Busy({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" className={cn("busy size-4 shrink-0", className)}>
      <path d={STUD} opacity=".28" />
      <path d={STUD} pathLength={100} strokeDasharray="30 70" />
    </svg>
  );
}
