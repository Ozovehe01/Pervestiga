// How the Research map draws: each note's outcome as a mark, and each kind of connection as a line.
// Shared by everything that draws it.
import { broken, seeded } from "@/lib/ui/trace";
import type { EdgeKind, Mark } from "@/lib/notes/graph";

/** Links: a thin grey line; sub-notes: dashed; attempts (derived from a note): the strongest line. */
export const EDGE_STYLE: Record<EdgeKind, { stroke: string; width: number; dash?: string }> = {
  link: { stroke: "var(--muted)", width: 1 },
  parent: { stroke: "var(--faint)", width: 1, dash: "4 4" },
  derived: { stroke: "var(--fg)", width: 1.5 },
};

/** A connection, on the way a discharge would take (lib/ui/trace.ts): always the same way between the same two notes. */
export function edgePath(from: { x: number; y: number }, to: { x: number; y: number }, id: string): string {
  let seed = 7;
  for (let i = 0; i < id.length; i++) seed = (seed * 31 + id.charCodeAt(i)) | 0;
  const far = Math.hypot(to.x - from.x, to.y - from.y);
  return `M${broken([from.x, from.y], [to.x, to.y], seeded(seed), { step: 18, wild: Math.min(0.12, 14 / Math.max(far, 40)) }).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;
}

/** Outcome as a mark: green (successful), red and split through (failed), hollow (unmarked). */
export function NodeMark({ mark, r }: { mark: Mark; r: number }) {
  // Cut like everything else. A failed one is split through, so it reads without its colour too.
  const cut = (s: number) => {
    const c = s * 0.42;
    return `M${-c} ${-s}H${c}L${s} ${-c}V${c}L${c} ${s}H${-c}L${-s} ${c}V${-c}Z`;
  };
  if (mark === "failed")
    return (
      <g>
        <path d={cut(r)} fill="var(--fail)" />
        <path d={`M${r * 0.5} ${-r * 1.1}L${-r * 0.3} ${-r * 0.05}L${r * 0.3} ${r * 0.1}L${-r * 0.45} ${r * 1.1}`} fill="none" stroke="var(--bg)" strokeWidth={Math.max(1.1, r * 0.26)} strokeLinejoin="bevel" />
      </g>
    );
  if (mark === "success") return <path d={cut(r)} fill="var(--ok)" />;
  return <path d={cut(r - 0.75)} fill="var(--bg)" stroke="var(--fg)" strokeWidth={1.5} />;
}
