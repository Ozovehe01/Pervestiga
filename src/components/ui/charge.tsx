// The small parts of the storm, for everything the big one (storm.tsx) is too much for. Each says
// something: an arc means it is working right now, a channel is lit as far as it has got, and a mark
// says how something ended. Shapes only; the timing is in globals.css ("charge").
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

/** How something ended: it reached the ground, it broke off on the way, or nobody has said yet. */
export function Mark({ worked, className }: { worked: boolean | null; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="bevel" className={cn("size-3.5 shrink-0", className)}>
      {worked === null ? <path d="M8 3.6 12.4 8 8 12.4 3.6 8Z" /> : worked ? <path d="M9.6 1 5.2 7.6h5.4L7 14.4M2.6 14.6h10.8" /> : <path d="M9.6 1 6.4 5.8M4.4 8.2h3.2M9.8 10.2 8.2 12.8" />}
    </svg>
  );
}

/** Where you are: a branch in from the edge of the screen to the place that is open. Its link is `relative`. */
export function Struck({ from }: { from: "left" | "top" }) {
  return from === "left" ? (
    <svg aria-hidden viewBox="0 0 22 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="bevel" className="struck absolute -left-3 top-1/2 h-4 w-[22px] -translate-y-1/2">
      <path pathLength="1" d="M0 3.6 4.6 4.8 7 9 11.6 7.4 14.4 10.4 21 8" />
      <path pathLength="1" strokeWidth=".8" d="M7 9 9.6 13.4 13 14.6" />
    </svg>
  ) : (
    <svg aria-hidden viewBox="0 0 16 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="bevel" className="struck absolute left-1/2 top-0 h-[7px] w-[11px] -translate-x-1/2">
      <path pathLength="1" d="M10.4 0 9 3 5.8 4 8.4 6.8 7.6 10" />
      <path pathLength="1" strokeWidth=".8" d="M9 3 12.4 5 13.2 7.4" />
    </svg>
  );
}

/** How far something has got: a channel, lit as far as it has reached. The numbers beside it say it in words. */
export function Channel({ part, tone = "fg", className, ...rest }: { part: number; tone?: "fg" | "fail" | "run" } & Omit<React.ComponentProps<"div">, "part">) {
  return (
    <div className={cn("relative h-3", className)} {...rest}>
      <div className="channel-x absolute inset-0 text-line" />
      <div className={cn("channel-x absolute inset-0", { fg: "text-fg", fail: "text-fail", run: "text-run" }[tone])} style={{ clipPath: `inset(0 ${100 - Math.min(100, Math.max(0, part * 100))}% 0 0)` }} />
    </div>
  );
}
