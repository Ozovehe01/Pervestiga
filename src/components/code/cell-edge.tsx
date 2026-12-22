"use client";
// A cell's own edge, from its first line to its last: where one cell ends and the next begins, and how
// this one's last run went, at a glance. The words beside the output say the same.
import { useState } from "react";
import type { EdgeState } from "@/lib/run/edge";
import { cn } from "@/lib/ui/format";

/** Its cell is `relative`; it stands in the page's margin. */
export function CellEdge({ state }: { state: EdgeState }) {
  const [ran, setRan] = useState(false); // seen running here, so its end is shown as it happens
  if (state === "running" && !ran) setRan(true);
  const place = "pointer-events-none absolute inset-y-0";
  if (state === "running") return <span aria-hidden data-edge={state} className={cn(place, "cell-live -left-[17px] w-3 lg:-left-[25px]")} />;
  return (
    <span
      aria-hidden
      data-edge={state}
      className={cn(place, "-left-3 w-[3px] lg:-left-5", state === "ok" && "bg-ok", state === "failed" && "bg-fail", state === "none" && "bg-line", state === "stale" && "border-l-[3px] border-dashed border-faint", ran && (state === "ok" || state === "failed") && "cell-struck")}
    />
  );
}
