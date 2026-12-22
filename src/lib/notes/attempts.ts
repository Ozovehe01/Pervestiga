// The experiment tree, pure: a note and its attempts (derived_from), each with the one change it
// tries and its score against the note it came from. The Android app's core/Attempts.kt is a port
// (shared cases: tests/fixtures/attempts.ts).
import { lineDiff } from "../ai/fix";
import { chartDefault, loggedColumns, numericColumn } from "../run/logged";
import type { Logged } from "../run/outputs";

type Item = { id: string; title: string; derived_from: string | null; created_at: string };
export type Branch<T> = { note: T; depth: number };

/** The whole family of a note, from its first ancestor down: each note before its own attempts, oldest first. */
export function family<T extends Item>(id: string, notes: readonly T[]): Branch<T>[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  let root = byId.get(id);
  if (!root) return [];
  for (const seen = new Set([root.id]); root.derived_from && byId.has(root.derived_from) && !seen.has(root.derived_from); seen.add(root.id)) root = byId.get(root.derived_from)!;
  const kids = new Map<string, T[]>();
  for (const n of notes) if (n.derived_from) kids.set(n.derived_from, [...(kids.get(n.derived_from) ?? []), n]);
  const out: Branch<T>[] = [];
  const done = new Set<string>();
  const walk = (n: T, depth: number) => {
    if (done.has(n.id)) return;
    done.add(n.id);
    out.push({ note: n, depth });
    for (const k of (kids.get(n.id) ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) walk(k, depth + 1);
  };
  walk(root, 0);
  return out;
}

const CHANGE = /^\*\*Change:\*\*[ \t]*(.*)$/m;

/** The change an attempt says it tries: the note's "**Change:** …" line; "" when it has none. */
export const changeOf = (body: string): string => body.match(CHANGE)?.[1]?.trim() ?? "";

/** The text of a new attempt: its own change on top, in place of the one copied from the note it came from. */
export function withChange(body: string, change: string): string {
  const rest = body.replace(/^\*\*Change:\*\*.*\n*/m, "");
  const said = change.replace(/\s+/g, " ").trim();
  return said ? `**Change:** ${said}\n${rest.trim() ? `\n${rest.replace(/^\n+/, "")}` : ""}` : rest;
}

type CellCode = { content: string };
/** How an attempt's code differs from the code it started from, cell by cell in order: "3 lines changed in cell 2"; "" when it doesn't. */
export function codeChange(from: readonly CellCode[], to: readonly CellCode[]): string {
  let lines = 0;
  const cells: number[] = [];
  for (let i = 0; i < Math.max(from.length, to.length); i++) {
    const a = from[i]?.content ?? "";
    const b = to[i]?.content ?? "";
    if (a === b) continue;
    const ops = lineDiff(a, b);
    const n = Math.max(ops.filter((o) => o.kind === "add" && (a || o.text)).length, ops.filter((o) => o.kind === "del" && (b || o.text)).length);
    if (!n) continue;
    lines += n;
    cells.push(i + 1);
  }
  if (!cells.length) return "";
  return `${lines} line${lines === 1 ? "" : "s"} changed in ${cells.length > 3 ? `${cells.length} cells` : `cell${cells.length === 1 ? "" : "s"} ${cells.join(", ")}`}`;
}

type Run = { noteId: string; ranAt: string; outcome: string; logged: Logged };

/** The numbers the family's finished runs logged, which it can be scored by; the one to open on first. */
export function metricsOf(runs: readonly Run[]): string[] {
  const ok = runs.filter((r) => r.outcome === "ok");
  const all = loggedColumns(ok).filter((c) => numericColumn(ok, c));
  const first = chartDefault(all);
  return first ? [first, ...all.filter((c) => c !== first)] : [];
}

/** A note's score: what its newest finished run logged under that name; null when none did. */
export function scoreOf(noteId: string, runs: readonly Run[], metric: string): number | null {
  let best: Run | null = null;
  for (const r of runs) if (r.noteId === noteId && r.outcome === "ok" && typeof r.logged[metric] === "number" && (!best || r.ranAt > best.ranAt)) best = r;
  return best ? (best.logged[metric] as number) : null;
}

/** Whether a score going up is better, by the name's own words; null when the name doesn't say. */
export function higherIsBetter(metric: string): boolean | null {
  const w = metric.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/);
  if (w.some((x) => /^(loss|err|error|errors|rmse|mse|mae|mape|perplexity|ppl|wer|cer|fid|nll|logloss|brier|latency|seconds|regret)$/.test(x))) return false;
  if (w.some((x) => /^(acc|accuracy|f1|auc|auroc|auprc|score|r2|precision|recall|sensitivity|specificity|bleu|rouge|dice|iou|map|ndcg|reward|psnr|ssim|correct)$/.test(x))) return true;
  return null;
}
