// Asking before building: the proposal the user reads, and the checks on a step's calls. Whether a
// request is held as a proposal, and whether a reply approves one, is decided from what the user's
// message means (lib/ai/contract.ts), on the server, so the web and Android apps both get it.
import type { AgentReply } from "./agent";
import { askIn } from "./ask";

/** How a proposal starts: the next request, which answers it, is the go-ahead. Kept at the start, so a cut history still shows it. */
export const PROPOSAL_HEAD = "**Proposal.** Nothing in the note has changed yet.";
/** How a proposal ends. */
export const PROPOSAL_ASK = "Say **go** to start, or tell me what to change.";

/** Said back to the model for each call of its first step when it planned work the user hasn't agreed to. */
export const NOT_YET =
  "Not run: this is new work, and the user hasn't agreed to it yet. Nothing in the note was changed. Call no tool except finish. Write your proposal for the user as their research partner: what you understand the goal to be; your plan as short numbered steps (what you'd build, which data, the method and the baseline to compare with, how you'd tell whether it worked, and whether it needs the server or a GPU); one assumption that looks weak, or a simpler way to test the idea; and the two or three questions whose answers change the design. Then call finish with it.";

/** Whether the first step of a request starts multi-step work: it set a plan. */
export const startsWork = (reply: Pick<AgentReply, "plan">) => !!reply.plan?.length;

/**
 * The proposal the user reads: what the model wrote (its plan as a list when it didn't write one),
 * between the head and the ask. No calls, no plan to tick: the request ends here.
 */
export function proposalReply(text: string, plan: readonly string[] | undefined): AgentReply {
  const body = text.trim() || (plan?.length ? `Here's how I'd do it:\n\n${plan.map((s, i) => `${i + 1}. ${s}`).join("\n")}` : "");
  // A proposal that ends with its own question (lib/ai/ask.ts) is answered by picking; else the plain go.
  return { message: [PROPOSAL_HEAD, body, askIn(body) ? "" : PROPOSAL_ASK].filter(Boolean).join("\n\n"), calls: [], done: true, finished: true, proposal: true };
}

/** The calls that change the note, the user's library or the files on their phone: made on a first step only for a specific instruction. */
const CHANGES = new Set(["add_cell", "edit_cell", "run_cell", "delete_cell", "write_note", "write_cell_note", "replace_note", "save_data", "write_file", "edit_file"]);
// A shell command isn't one: looking around (ls, a package's version) comes before a proposal, and what it changes is listed and undone.
export const changesNote = (reply: Pick<AgentReply, "calls">) => reply.calls.some((c) => CHANGES.has(c.tool));

/**
 * Replacing the user's own note text needs their say-so: a replace_note is made only when the request
 * asks for a change to the note's text (a short, separate check); otherwise it's held
 * and the agent asks.
 */
export const TEXT_RULES =
  "A user of a research notebook wrote this to its AI assistant. Does the message ask the assistant to change, rewrite, shorten, correct, move or remove text that is already in the note (its prose, not its code cells)? Reply with one word: YES or NO.";

/** The text check's answer: true only for a clear YES. */
export const readTextAsk = (content: string) => ({ yes: /^\W*YES\b/i.test(content.trim()) });

/** Told to the agent for a replace_note the request didn't ask for: nothing changed. */
export const HELD_TEXT =
  "Your replace_note wasn't made: it changes text the user wrote, and they didn't ask for that. Nothing in the note changed. If it should change, say what and why in your answer (call finish) and ask; to add text, use write_note.";

/**
 * The reply without its replace_note calls (and their ids, so each remaining call keeps its own
 * result), with HELD_TEXT said back; null when it has none.
 */
export function withoutReplaceNote<R extends Pick<AgentReply, "calls" | "ids" | "problems">>(reply: R): R | null {
  const keep = reply.calls.map((c) => c.tool !== "replace_note");
  if (keep.every(Boolean)) return null;
  return {
    ...reply,
    calls: reply.calls.filter((_, i) => keep[i]),
    ...(reply.ids ? { ids: reply.ids.filter((_, i) => keep[i]) } : {}),
    problems: [...(reply.problems ?? []), HELD_TEXT],
  };
}
