// A cell's own edge, from its first line to its last: where one cell ends and the next begins, and how
// its last run went, at a glance. The words beside the output say the same.
import type { EdgeState } from "@/lib/run/edge";
import { cn } from "@/lib/ui/format";

/** Its cell is `relative`; it stands in the page's margin. */
export function CellEdge({ state }: { state: EdgeState }) {
  return <span aria-hidden data-edge={state} className={cn("pointer-events-none absolute inset-y-0 -left-3 w-[3px] lg:-left-5", { ok: "bg-ok", failed: "bg-fail", none: "bg-line" }[state])} />;
}
