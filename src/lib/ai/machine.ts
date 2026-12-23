// The workspace's cloud machine as the app talks to it (POST /api/machine): one Linux computer per
// user on Modal, with a folder and a lasting shell for each note. The Assistant's shell and the user's
// own terminal are the same one. Pure: the shapes, and what is said of them. The machine itself:
// lib/server/machine.ts, and pv_machine.py inside it.
import { z } from "zod";

/** Longest a request waits for more output before answering with what there is. */
export const MACHINE_WAIT_S = 45;
/** Longest wait for a command in the user's own terminal: it is theirs, and goes on until it ends or they stop it. */
export const TERMINAL_LIMIT_S = 24 * 3600;
/** A command's own time limit when it asks for one: as long as a machine lives. */
export const MACHINE_COMMAND_S = { default: 24 * 3600, max: 24 * 3600 } as const;

/** Which of the note's terminals: each is a shell of its own, and the first, when none is said, the Assistant's too. */
const tab = z.number().int().min(1).max(999).optional();
/** A job's number, and after @ the machine it is on when that isn't the user's own: 3@gpu. */
export const MACHINE_JOB = /^\d{1,9}(?:@[a-z][a-z0-9]{0,9})?$/;
const job = z.string().regex(MACHINE_JOB);
const wait = z.number().min(0).max(MACHINE_WAIT_S).default(20);
const path = z.string().trim().min(1).max(1_000);
const text = z.string().max(400_000);
const mark = z.string().regex(/^[0-9a-f]{40}$/);
/** The terminal a command runs in, for a person (or the agent) to type in. */
const tty = z.object({ columns: z.number().int().min(20).max(400), lines: z.number().int().min(5).max(200), /** It is drawn on a light ground, for a program that asks. */ light: z.boolean().optional() });
export const machineAsk = z.discriminatedUnion("op", [
  z.object({ op: z.literal("run"), command: z.string().trim().min(1, "Give a command to run").max(60_000), wait, limit: z.number().int().min(1).max(TERMINAL_LIMIT_S).default(MACHINE_COMMAND_S.default), mark: mark.optional(), tty: tty.optional(), tab, /** Sent by the Assistant: whether the user agreed to a GPU for its request. */ gpuOk: z.boolean().optional() }),
  // What is typed to a command in a terminal: Enter is \r, Ctrl+C is \u0003; ESC[8;lines;columns t alone is its new size.
  z.object({ op: z.literal("type"), job, text: z.string().min(1).max(60_000) }),
  z.object({ op: z.literal("poll"), job, at: z.number().int().min(0).default(0), wait, mark: mark.optional() }),
  z.object({ op: z.literal("stop"), job }),
  // Tab: what the line being typed could go on with.
  z.object({ op: z.literal("complete"), line: z.string().max(4_000), tab }),
  z.object({ op: z.literal("jobs") }),
  // What ended there isn't shown again; closed, what runs in it ends too, and it is as new.
  z.object({ op: z.literal("clear"), tab, close: z.boolean().default(false) }),
  z.object({ op: z.literal("read"), path, line: z.number().int().min(1).optional() }),
  z.object({ op: z.literal("write"), path, text }),
  z.object({ op: z.literal("edit"), path, find: text.min(1), replace: text.default(""), all: z.boolean().default(false) }),
  z.object({ op: z.literal("mark"), label: z.string().max(200).default("") }),
  z.object({ op: z.literal("diff"), mark }),
  z.object({ op: z.literal("undo"), mark, only: z.array(path).max(400).optional() }),
]);
/** `fresh`: a cell has run since, so what it wrote in /lab is read again first. */
export const machineRequest = z.intersection(z.object({ note: z.uuid(), fresh: z.boolean().optional() }), machineAsk);
export type MachineAsk = z.input<typeof machineAsk>;

/** A command's state: the output from where it was read to, and how it ended once it has. */
export interface ShellOutput {
  job: string;
  text: string;
  at: number;
  done: { exit: number | null; why: string; seconds: number } | null;
  cwd: string;
  /** The terminal it runs in, as large as it is now. */
  columns?: number;
  lines?: number;
  /** Jobs still going, this one included. */
  running: string[];
  /** Once it is over: every file changed since the mark it was given. */
  files?: MachineFileChange[];
}
export interface MachineFileChange { path: string; kind: "added" | "changed" | "deleted" }
/** One command in the terminal, the user's or the agent's: the end of what it printed, and how it ended. */
export interface TerminalJob { job: string; command: string; text: string; cut: boolean; done: ShellOutput["done"]; /** All it has printed, in bytes. */ size?: number; /** Its terminal, when it runs in one. */ columns?: number; lines?: number; tab?: number }
export interface MachineAnswers {
  run: ShellOutput;
  poll: ShellOutput;
  type: Record<string, never>;
  /** The word being typed, and every whole word it could be. */
  complete: { word: string; options: string[] };
  stop: ShellOutput;
  /** The terminal as it stands. Asking never starts the machine or keeps it awake; `asleep` when there is none. */
  jobs: { jobs: TerminalJob[]; cwd: string; /** The other terminals open, and where each is. */ tabs?: { tab: number; cwd: string }[]; asleep?: boolean };
  clear: Record<string, never>;
  read: { text: string; lines: number; path: string };
  write: { path: string; made: boolean; before: string; after: string; lines: number };
  edit: { path: string; count: number; line: number; before: string; after: string };
  mark: { mark: string };
  diff: { files: MachineFileChange[]; count: number; text: string; cut: boolean };
  undo: { files: MachineFileChange[]; count: number };
}

/** The machine couldn't be asked: there is no connection. What runs there goes on. */
export class Unreached extends Error {
  constructor() {
    super("No internet connection. Try again when you’re online.");
  }
}

/** The machine, for one note. Throws with text for whoever asked (the agent reads it as the call's result). */
export interface Machine {
  ask<K extends keyof MachineAnswers>(ask: Extract<MachineAsk, { op: K }>, signal?: AbortSignal): Promise<MachineAnswers[K]>;
  /** A server cell has run: what it wrote is read again before the next command. */
  cellRan(): void;
}

/** The machine as one of the note's terminals has it. */
export const inTab = (m: Machine, tab: number): Machine => ({ ask: (a, signal) => m.ask(a.op === "run" || a.op === "complete" || a.op === "clear" ? { ...a, tab } : a, signal), cellRan: () => m.cellRan() });

/** The machine over any way of calling the app's routes (the page's fetch, or the server's own while the user is away). */
export function machineOver(note: string, post: (body: unknown, signal?: AbortSignal) => Promise<unknown>): Machine {
  let fresh = false;
  return {
    async ask(ask, signal) {
      const again = fresh;
      fresh = false;
      try {
        const answer = (await post({ note, ...ask, ...(again ? { fresh: true } : {}) }, signal)) as Partial<ShellOutput>;
        // What another machine wrote is read again too.
        if (answer.done && answer.job?.includes("@")) fresh = true;
        return answer as never;
      } catch (e) {
        fresh ||= again;
        throw e;
      }
    },
    cellRan: () => void (fresh = true),
  };
}

/** Another machine than the user's own, asked for at the start of a command: `gpu 2h A100 python3 train.py`, `on test1 make`. */
export interface Elsewhere { on: string; /** What to run; "" when nothing was given, "off" to end it. */ command: string; card?: string; seconds?: number }
/** What the command says of where it runs; null: on the user's own machine, as every other. */
export function elsewhere(command: string, cards: readonly string[]): Elsewhere | null {
  const named = /^on[ \t]+([a-z][a-z0-9]{0,9})(?:\s+([\s\S]*))?$/.exec(command);
  if (named && named[1] !== "gpu") return { on: named[1]!, command: (named[2] ?? "").trim() };
  const gpu = /^(?:on[ \t]+)?gpu(?:\s+([\s\S]*))?$/.exec(command);
  if (!gpu) return null;
  let rest: string = (gpu[1] ?? "").trim();
  const out: Elsewhere = { on: "gpu", command: "" };
  for (;;) {
    const word: string = /^(\S+)(?:\s+|$)/.exec(rest)?.[1] ?? "";
    const time = /^(\d+(?:\.\d+)?)(m|min|h|hr|hours?)$/.exec(word);
    const card = cards.find((c) => c.toLowerCase() === word.toLowerCase());
    if (time && out.seconds === undefined) out.seconds = Math.ceil(Number(time[1]) * (time[2]!.startsWith("h") ? 3600 : 60));
    else if (card && !out.card) out.card = card;
    else break;
    rest = rest.slice(word.length).trim();
  }
  return { ...out, command: rest };
}

// CSI and OSC sequences, and the other control characters a terminal acts on rather than shows.
const ESCAPES = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_()][0-9A-Za-z]?|[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f]/g;

/** Output as a person reads it: no colour codes, and a progress bar redrawn on one line shown as it ended. */
export function plainOutput(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(ESCAPES, "")
    .split("\n")
    .map((l) => (l.includes("\r") ? (l.split("\r").filter(Boolean).at(-1) ?? "") : l))
    .join("\n");
}

/** Long output, cut in the middle: how it started and how it ended are what matter. */
export function middleCut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.35);
  const tail = max - head - 60;
  const from = text.lastIndexOf("\n", head) > head / 2 ? text.lastIndexOf("\n", head) : head;
  const at = text.indexOf("\n", text.length - tail);
  const to = at > 0 && at < text.length - tail / 2 ? at + 1 : text.length - tail;
  return `${text.slice(0, from)}\n… ${text.slice(from, to).split("\n").length} lines not shown …\n${text.slice(to)}`;
}
