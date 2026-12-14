// A question the Assistant puts to the user when it is blocked on a decision only they can make:
// one question, two to four options of its own (not a generic yes/no), the recommended one first.
// It comes as finish's "ask" (lib/ai/agent.ts AGENT_TOOLS) and is kept in the answer's text as a
// block this file writes and reads back, so it survives the saved turn, the history the agent
// reads, and apps that only show text. The panel pops it out as choices; the user picks one or
// types their own answer.
import { z } from "zod";

export interface AskOption {
  label: string;
  description: string;
}
export interface UserAsk {
  question: string;
  options: AskOption[];
}

/** The block's opening, in the answer's text. */
export const ASK_HEAD = "**Your call:**";

const one = (s: string) => s.replace(/\s+/g, " ").trim();
const askShape = z.object({
  question: z.string().transform(one).pipe(z.string().min(3).max(300)),
  options: z
    .array(z.object({ label: z.string().transform(one).pipe(z.string().min(1).max(60)), description: z.string().default("").transform(one).pipe(z.string().max(200)) }))
    .min(2)
    .max(4),
});

/** finish's "ask" as the model gave it, or null when it isn't a usable question (fewer than two distinct options, …). */
export function readAsk(value: unknown): UserAsk | null {
  const r = askShape.safeParse(value);
  if (!r.success) return null;
  const labels = r.data.options.map((o) => o.label.replace(/[*_`]/g, "").toLowerCase());
  if (new Set(labels).size !== labels.length) return null;
  return { question: r.data.question, options: r.data.options.map((o) => ({ label: o.label.replace(/[*_`]/g, ""), description: o.description })) };
}

/** The question as it is kept in the answer's text (read back by askIn). */
export function askBlock(a: UserAsk): string {
  return [`${ASK_HEAD} ${a.question}`, a.options.map((o, i) => `${i + 1}. **${o.label}**${o.description ? ` — ${o.description}` : ""}`).join("\n")].join("\n\n");
}

/** The question an answer ends with (written by askBlock), or null. */
export function askIn(text: string): UserAsk | null {
  const at = text.lastIndexOf(ASK_HEAD);
  if (at < 0) return null;
  const [head = "", ...rest] = text.slice(at + ASK_HEAD.length).split("\n");
  const options: AskOption[] = [];
  for (const line of rest) {
    const m = /^(\d)\. \*\*(.+?)\*\*(?: — (.*))?$/.exec(line.trim());
    if (m && Number(m[1]) === options.length + 1) options.push({ label: m[2]!, description: m[3] ?? "" });
    else if (line.trim() && options.length) break;
  }
  return options.length >= 2 ? { question: head.trim(), options } : null;
}

/** The answer's text without its question block (the pop-out shows the question instead). */
export function withoutAsk(text: string): string {
  const at = text.lastIndexOf(ASK_HEAD);
  return at < 0 || !askIn(text) ? text : text.slice(0, at).trimEnd();
}

/** What a picked option sends: its label, without the "(Recommended)" mark. */
export function pickText(o: AskOption): string {
  return o.label.replace(/\s*\(recommended\)\s*$/i, "").trim();
}

/** For the finish tool: when to ask, and how (shown to the model). */
export const ASK_TOOL_DESCRIPTION =
  "Optional. Only when you are blocked on a decision that is truly the user's to make, one you can't settle from their request, the note, the data or a sensible default: a choice between real options that changes what you build or spend (which of two datasets, which target to predict, a GPU budget against a smaller CPU version, which of two directions after a result). It pops up for the user as choices to pick from. One question, self-contained (name the things it's about), with two to four distinct options specific to it, each a short label and what picking it means (its trade-off, time or GPU cost). If you recommend one, put it first and end its label with (Recommended). Never ask whether your plan is fine or whether to go on: that is what your proposal and its Go are for. Don't ask what a conventional default or the note already answers: pick it and say so. Leave it out otherwise.";

export const ASK_RULE =
  "When you are blocked on a decision only the user can make, call finish with \"ask\": one question with two to four options of its own (labels and what each means; the recommended one first, marked (Recommended)). The user picks one or types their own answer. Don't use it for decisions you can settle yourself from the request, the note or a sensible default (pick, and say which), for whether to go on, or for more than the one question that matters most; put lesser questions in your answer's text.";
