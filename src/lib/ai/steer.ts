// What the user writes while the Assistant is working: read between two calls, so the work changes
// course without being stopped; and the go it asks for, which never comes with work already under
// way. Pure: the page, the server and the Android app (core Steer.kt) say the same.
import { ASSISTANT_LIMITS } from "../../config/app";

/** The messages waiting for the loop (runAgent), and what it tells of the call it is making. */
export interface Steer {
  waiting: () => boolean;
  /** The messages waiting, oldest first; each is given once. */
  take: () => string[];
  /** The call being made now can be cut short with this; null between calls. */
  call?: (cut: AbortController | null) => void;
  /** With messages waiting when it finishes, it goes on with them in this request (the server, which can't start another). */
  goOn?: boolean;
}

/** A message as the agent reads it, with its calls' results. */
export const wroteNote = (text: string) =>
  `The user wrote this to you while you were working:\n"""\n${text}\n"""\nIt comes before what you had planned: answer it in a line of your text if it asks something, change what you are doing if it says so, and leave the rest of the request as it was. If it says to stop, call finish now with where things stand.`;

/** The result of a call that wasn't made because the user had written meanwhile. */
export const NOT_MADE = "Not made: the user wrote to you first (below). Make this call again only if it still fits what they say.";
/** Added to the result of a call the user cut short to be read at once. */
export const CUT_SHORT = "The user ended this early so you would read their message (below) now.";
/** What a call cut short gave: as far as it got, and not a failure. */
export function cutShort<A extends { text: string; tone: string; detail?: unknown }>(made: { result: string; action: A }, doing: string): { result: string; action: A } {
  if (!/^That call failed: /.test(made.result)) return { result: `${made.result}\n${CUT_SHORT}`, action: { ...made.action, tone: "plain" } };
  return { result: CUT_SHORT, action: { ...made.action, text: `${doing.replace(/…$/, "")} · ended early`, tone: "plain", detail: undefined } };
}

/** The calls worth cutting short: the ones that take time. A change to the note or a file is let finish, so Undo knows of it. */
export const CAN_CUT: readonly string[] = ["run_cell", "try_code", "try_model", "shell", "shell_more", "ask_note", "find_papers", "find_notes", "find_models", "find_datasets"];

/** What was asked in one request, its later messages included, within what a kept turn holds (the first words are cut before the newest). */
export function wholeRequest(request: string, said: readonly string[] = []): string {
  if (!said.length) return request;
  const max = ASSISTANT_LIMITS.maxRequestChars;
  const later = said.join("\n\n");
  const room = max - later.length - 2;
  if (room >= request.length) return `${request}\n\n${later}`;
  const kept = Math.max(200, room);
  return `${request.length > kept ? `${request.slice(0, kept - 1)}…` : request}\n\n${later.slice(-(max - 2 - Math.min(kept, request.length)))}`;
}

/** A sentence that asks the user for the go, in the Assistant's own words (proposal.ts PROPOSAL_ASK and the ways it is put). */
const GO = /\b(say|reply|type|tell me)\b[^.!?\n]{0,12}["“*_]*\b(go|yes|start|proceed)\b|\b(shall|should|can|may) i (go ahead|start|begin|proceed|continue|run (it|this|them))\b[^.!?\n]*\?|\b(do you want|would you like|want) me to (go ahead|start|begin|proceed|continue|run (it|this|them))\b[^.!?\n]*\?|\bwaiting for (your|the) (go|ok|okay|approval|confirmation)\b/i;

const sentences = (text: string) => text.match(/[^.!?\n]*[.!?]+["”*_)]*[ \t]*|[^.!?\n]+[ \t]*|\n+/g) ?? [];

/** Whether the text asks the user for the go. */
export const asksGo = (text: string) => GO.test(text);

/** The text without the sentences that ask for the go: the work was agreed and is under way, so there is nothing to answer. */
export const withoutGo = (text: string) =>
  sentences(text).filter((s) => !GO.test(s)).join("").replace(/\n{3,}/g, "\n\n").trim();
