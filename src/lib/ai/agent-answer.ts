// A finished Assistant request as it is kept with its note. Pure: the page keeps it, or the server
// when the page was left.
import { agentSummary, hasChanges, keptChanges, type AgentAction, type AgentState, type AgentUndo } from "./agent";
import { headCut, type AssistantAnswer } from "./assistant";

/** Whole seconds between two times (to now when `to` is left out). */
export const seconds = (from: string, to?: string) => Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000));

/** How much of what it said is kept with the turn (lib/ai/assistant.ts agentLog); while it works, all of it is read. */
const KEPT_WORDS = 12;

/** What it said along the way (its last words are the answer once it is done), and what it did, each knowing the words it came after. */
export function toldInOrder(s: AgentState): { narration: string[]; actions: AgentAction[] } {
  const said = s.steps.flatMap((st, i) => (st.message.trim() ? [{ i, text: st.message.trim() }] : []));
  const kept = (s.status === "done" ? said.slice(0, -1) : said).slice(s.status === "working" ? 0 : -KEPT_WORDS);
  const actions = s.steps.flatMap((st, i) => {
    const after = kept.findLastIndex((w) => w.i <= i);
    return st.actions.map((a) => (after < 0 ? a : { ...a, after }));
  });
  return { narration: kept.map((w) => w.text), actions };
}

/** The same as one list, for reading: words, then what followed them. Turns kept before `after` have their words first. */
export function inOrder(narration: readonly string[], actions: readonly AgentAction[]): (string | AgentAction[])[] {
  const out: (string | AgentAction[])[] = [];
  let said = 0;
  const say = (upTo: number) => {
    for (; said < Math.min(upTo, narration.length); said++) out.push(narration[said]!);
  };
  if (!actions.some((a) => a.after !== undefined)) say(narration.length);
  for (const a of actions) {
    if (a.after !== undefined) say(a.after + 1);
    const last = out.at(-1);
    if (Array.isArray(last)) last.push(a);
    else out.push([a]);
  }
  say(narration.length);
  return out;
}

/** Several things done one after the other, in one line: "Ran 5 commands · changed 2 files · 1 failed". */
export function didLine(actions: readonly AgentAction[]): string {
  const kinds: [(a: AgentAction) => boolean, string, string][] = [
    [(a) => a.detail?.kind === "terminal", "ran", "command"],
    [(a) => a.text.startsWith("Ran cell "), "ran", "cell"],
    [(a) => /^Read (?!note )/.test(a.text), "read", "file"],
    [(a) => /^(Created|Replaced|Rewrote|Edited|Changed) (?!cell |the note|note text)/.test(a.text), "changed", "file"],
  ];
  const counts = kinds.map(() => 0);
  let others = 0;
  for (const a of actions) {
    const k = kinds.findIndex(([is]) => is(a));
    if (k < 0) others++;
    else counts[k]!++;
  }
  const parts = kinds.flatMap(([, did, what], i) => (counts[i] ? [`${did} ${counts[i]} ${what}${counts[i] === 1 ? "" : "s"}`] : []));
  if (others) parts.push(`${others} ${parts.length ? "other " : ""}step${others === 1 ? "" : "s"}`);
  const failed = actions.filter((a) => a.tone === "fail").length;
  if (failed) parts.push(`${failed} failed`);
  const line = parts.join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** What a finished request keeps with its turn: the summary the history reads, its answer, how it went, and what Undo needs. */
export function keptAnswer(final: AgentState, run: { at: string; undo: AgentUndo }, ended: string): AssistantAnswer {
  const said = final.steps.map((st) => st.message.trim()).filter(Boolean);
  const answer = final.status === "done" ? (said.at(-1) ?? "") : final.status === "failed" ? final.message : "Stopped.";
  // Within what the kept turn allows (lib/ai/assistant.ts agentLog), or it couldn't be read back.
  const told = toldInOrder(final);
  const narration = told.narration.map((m) => headCut(m, 4_000));
  const actions = told.actions.slice(-60).map((a) => ({ ...a, text: headCut(a.text, 300) }));
  const changes = keptChanges(run.undo);
  const log = { secs: seconds(run.at, ended), narration, actions, ...(final.plan ? { plan: final.plan } : {}) };
  // A turn is kept within 200 KB: the oldest steps' details go first when it would be more.
  for (let i = 0; JSON.stringify({ log, changes }).length > 150_000 && i < log.actions.length; i++) log.actions[i] = { ...log.actions[i]!, detail: undefined };
  const kept: AssistantAnswer = { kind: "prose", text: agentSummary(final.steps), answer, log, ...(final.steps.at(-1)?.proposal ? { proposal: true } : {}) };
  return hasChanges(changes) ? { ...kept, changes } : kept;
}
