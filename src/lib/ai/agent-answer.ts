// A finished Assistant request as it is kept with its note. Pure: the page keeps it, or the server
// when the page was left.
import { agentSummary, hasChanges, keptChanges, type AgentState, type AgentUndo } from "./agent";
import { headCut, type AssistantAnswer } from "./assistant";

/** Whole seconds between two times (to now when `to` is left out). */
export const seconds = (from: string, to?: string) => Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000));

/** What a finished request keeps with its turn: the summary the history reads, its answer, how it went, and what Undo needs. */
export function keptAnswer(final: AgentState, run: { at: string; undo: AgentUndo }, ended: string): AssistantAnswer {
  const said = final.steps.map((st) => st.message.trim()).filter(Boolean);
  const answer = final.status === "done" ? (said.at(-1) ?? "") : final.status === "failed" ? final.message : "Stopped.";
  // Within what the kept turn allows (lib/ai/assistant.ts agentLog), or it couldn't be read back.
  const narration = (final.status === "done" ? said.slice(0, -1) : said).slice(-12).map((m) => headCut(m, 4_000));
  const actions = final.steps.flatMap((st) => st.actions).slice(-60).map((a) => ({ ...a, text: headCut(a.text, 300) }));
  const changes = keptChanges(run.undo);
  const log = { secs: seconds(run.at, ended), narration, actions, ...(final.plan ? { plan: final.plan } : {}) };
  // A turn is kept within 200 KB: the oldest steps' details go first when it would be more.
  for (let i = 0; JSON.stringify({ log, changes }).length > 150_000 && i < log.actions.length; i++) log.actions[i] = { ...log.actions[i]!, detail: undefined };
  const kept: AssistantAnswer = { kind: "prose", text: agentSummary(final.steps), answer, log, ...(final.steps.at(-1)?.proposal ? { proposal: true } : {}) };
  return hasChanges(changes) ? { ...kept, changes } : kept;
}
