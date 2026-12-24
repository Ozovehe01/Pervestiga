/** What a cell's edge says (components/code/cell-edge.tsx). `none`: it hasn't run, or was stopped. */
export type EdgeState = "ok" | "failed" | "none";

export const edgeOf = (outcome: "ok" | "error" | "timeout" | "stopped" | null | undefined): EdgeState => (outcome === "ok" ? "ok" : outcome === "error" || outcome === "timeout" ? "failed" : "none");
