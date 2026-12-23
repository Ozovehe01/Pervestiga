// The note's terminals: the commands of each one's lasting shell, each with its screen, and what is typed to
// the ones still going. The first is the Assistant's too. Pure; what it shows: components/notes/terminal-dock.tsx.
// The Android app's core/Terminal.kt is the same.
import type { Machine, MachineAnswers, ShellOutput } from "../ai/machine";
import { inTab, TERMINAL_LIMIT_S, Unreached } from "../ai/machine";
import { Screen, screenOf } from "./screen";

export interface Block {
  key: number;
  /** Its number on the machine; null until it has started. */
  job: string | null;
  command: string;
  screen: Screen;
  /** Read up to here, in bytes. */
  at: number;
  /** Earlier output is not here any more. */
  cut: boolean;
  /** It runs in a terminal, so it can be typed to. */
  open: boolean;
  done: ShellOutput["done"];
  /** It never started, or can't be followed: why. */
  problem?: string;
  /** The sign-in page whose return was passed on to it, or that was put away, so it isn't asked for again. */
  signedIn?: string;
  /** The page it asked to have opened, once its screen showed a link to the same place too: the sign-in is over when that goes. */
  beside?: string;
  /** There is no connection to it for now; it goes on, and is found again. */
  away?: boolean;
  /** Only the end of what it drew is here: it is asked to draw its screen again. */
  stale?: boolean;
}

/** Whether a block is still going (or about to). */
export const going = (b: Block) => !b.done && b.problem === undefined;

export class Terminal {
  blocks: Block[] = [];
  cwd = "";
  /** The program being typed to; null: the next line is a new command. */
  live: Block | null = null;
  /** Goes up with every change, for whoever draws it. */
  version = 0;
  private next = 1;
  private told = new Set<() => void>();
  /** Commands start one after another, as in any shell. */
  private line: Promise<void> = Promise.resolve();
  private keys = new Map<string, string>();
  private sending = new Set<string>();
  private closed = new AbortController();
  /** Commands put away: the up arrow still finds them. */
  private past: string[] = [];

  constructor(private readonly machine: Machine, private size: { columns: number; lines: number; light?: boolean } = { columns: 80, lines: 24 }, readonly tab = 1) {}

  subscribe = (f: () => void) => {
    this.told.add(f);
    return () => void this.told.delete(f);
  };
  private changed() {
    this.version++;
    this.told.forEach((f) => f());
  }

  /** The shell as it stands on the machine: what ran before, or was run by the Assistant, shows too. */
  async look(): Promise<void> {
    if (this.closed.signal.aborted) this.closed = new AbortController();
    this.took(await this.machine.ask({ op: "jobs" }, this.closed.signal));
  }
  took(now: MachineAnswers["jobs"]): void {
    if (this.closed.signal.aborted) this.closed = new AbortController();
    // A machine that slept starts again in the note's folder.
    if (now.cwd || now.asleep) this.cwd = now.cwd;
    let after = 0;
    for (const j of now.jobs) {
      if (j.command.includes(PASS_ON)) continue;
      const known = this.blocks.findIndex((b) => b.job === j.job && b.command === j.command);
      if (known >= 0) {
        after = known + 1;
        const b = this.blocks[known]!;
        // Lost sight of, not ended: it is there to be read on from.
        if (b.problem !== undefined && !b.done) {
          b.problem = undefined;
          if (b.open && !j.done && !this.live) this.live = b;
        }
        if (going(b) && !this.following.has(b)) void this.follow(b);
        continue;
      }
      if (this.starting) continue; // one of these is the command just given
      const b: Block = { key: this.next++, job: j.job, command: j.command, screen: screenOf(j.text, j.columns, j.lines), at: j.size ?? 0, cut: j.cut, open: j.columns !== undefined, done: j.done };
      b.screen.replies = "";
      b.screen.copied = null; // copied when it was printed
      if (b.done) b.screen.asked = null; // a page from another time
      this.blocks.splice(after++, 0, b);
      if (going(b)) {
        b.stale = j.cut && b.screen.whole;
        void this.fit(b);
        if (b.open && !this.live) this.live = b;
        void this.follow(b);
      }
    }
    this.changed();
  }

  /** Stops looking; what runs goes on. */
  close(): void {
    this.closed.abort();
    this.following.clear();
  }

  private starting = 0;
  /** A command of the user's: after the one before it, unless that one was left running. */
  run(command: string): Block {
    const b: Block = { key: this.next++, job: null, command, screen: new Screen(this.size.columns, this.size.lines), at: 0, cut: false, open: true, done: null };
    this.blocks.push(b);
    this.line = this.line.then(() => this.start(b));
    this.changed();
    return b;
  }

  private async start(b: Block): Promise<void> {
    if (b.problem !== undefined) return; // taken back while it waited
    if (this.closed.signal.aborted) this.closed = new AbortController();
    const { signal } = this.closed;
    this.starting++;
    try {
      b.screen.resize(this.size.columns, this.size.lines);
      const r = await this.machine.ask({ op: "run", command: b.command, wait: 1, limit: TERMINAL_LIMIT_S, tty: { ...this.size } }, signal);
      b.job = r.job;
      this.blocks = this.blocks.filter((o) => o === b || o.job !== b.job || o.command !== b.command);
      this.take(b, r);
    } catch (e) {
      b.problem = said(e);
    } finally {
      this.starting--;
    }
    this.changed();
    if (!going(b)) return;
    void this.fit(b); // it may have changed while this started
    this.live = b;
    this.changed();
    await this.follow(b);
  }

  private take(b: Block, r: ShellOutput) {
    b.screen.feed(r.text, !!r.done);
    b.at = r.at;
    b.done = r.done;
    const { page } = b.screen;
    if (page && b.beside !== page && returnsTo(page) && linksOf(b).some((l) => sameHost(l, page))) b.beside = page;
    if (b.screen.replies) {
      const back = b.screen.replies;
      b.screen.replies = "";
      if (!r.done) this.send(b, back);
    }
    if (r.done) {
      if (r.cwd) this.cwd = r.cwd;
      if (this.live === b) this.live = null;
    }
  }

  private following = new Set<Block>();
  private async follow(b: Block): Promise<void> {
    if (this.following.has(b)) return;
    this.following.add(b);
    const { signal } = this.closed;
    let missed = 0;
    while (going(b) && !signal.aborted) {
      try {
        this.take(b, await this.machine.ask({ op: "poll", job: b.job!, at: b.at, wait: 25 }, signal));
        missed = 0;
        b.away = false;
      } catch (e) {
        if (signal.aborted) return;
        missed++;
        // Without a connection (the phone slept, a train went under) it is waited for, however long that takes.
        if (e instanceof Unreached) {
          b.away = missed > 1;
          this.changed();
          await new Promise((r) => setTimeout(r, Math.min(missed * 800, 4_000)));
        } else if (missed > 4) {
          b.problem = said(e);
          if (this.live === b) this.live = null;
        } else await new Promise((r) => setTimeout(r, missed * 800));
      }
      this.changed();
    }
    this.following.delete(b);
  }

  /**
   * A sign-in in the browser that ended on this computer's own address (http://localhost:…), which only a
   * program there can hear: the address is opened there, as the browser would, to its last page (some programs
   * wait for that one). What went wrong, in words; null when it was taken.
   */
  async handBack(address: string, b = this.live): Promise<string | null> {
    const page = signInOf(b)?.page;
    const at = b?.job?.split("@")[1];
    const there = !at ? "" : at === "gpu" ? "gpu " : `on ${at} `;
    try {
      const r = await this.machine.ask({ op: "run", command: `${there}${PASS_ON} '%{http_code}' -- '${address.trim().replace(/'/g, "%27")}'`, wait: 20, limit: 30, ...(there ? { gpuOk: true } : {}) });
      if (r.done?.exit === 7) return "The program is no longer waiting for this sign-in. Run it again.";
      if (r.done?.exit || /[45]\d\d\s*$/.test(r.text)) return "The program didn’t accept this address. Start the sign-in again.";
    } catch (e) {
      return said(e);
    }
    if (b && page) b.signedIn = page;
    this.changed();
    return null;
  }

  /** The user signed in another way, or won't: it isn't asked for any more. */
  leaveSignIn(b = this.live): void {
    if (b) b.signedIn = signInOf(b)?.page ?? b.signedIn;
    this.changed();
  }

  /** Typed to the program that is being typed to, exactly as given. */
  type(text: string): void {
    if (this.live) this.send(this.live, text);
  }
  /** The wheel, or a finger, went over the program's screen: `lines` turns (up: less than 0) over a cell. False: it isn't the program's. */
  wheel(lines: number, row?: number, column?: number): boolean {
    const said = this.live?.screen.wheel(lines, row, column) ?? null;
    if (said) this.type(said);
    return said !== null;
  }
  click(row: number, column: number): void {
    this.type(this.live?.screen.click(row, column) ?? "");
  }
  /** Text put in at once: marked as pasted when the program asks for that. */
  paste(text: string): void {
    const t = text.replace(/\r?\n/g, "\r");
    this.type(this.live?.screen.marksPaste ? `\u001b[200~${t}\u001b[201~` : t);
  }

  /** In order, whatever is typed while the last of it is still on its way going together. */
  private send(b: Block, text: string): void {
    const job = b.job;
    if (!job || !text) return;
    this.keys.set(job, (this.keys.get(job) ?? "") + text);
    if (this.sending.has(job)) return;
    this.sending.add(job);
    void (async () => {
      for (let t = this.keys.get(job); t; t = this.keys.get(job)) {
        this.keys.delete(job);
        await this.machine.ask({ op: "type", job, text: t }).catch(() => {});
      }
      this.sending.delete(job);
    })();
  }

  /** The window is another size now: what runs in it is told, once it settles. */
  resize(columns: number, lines: number, light?: boolean): void {
    if (this.sized && columns === this.size.columns && lines === this.size.lines && light === this.size.light) return;
    this.sized = true;
    this.size = { columns, lines, light };
    clearTimeout(this.settling);
    this.settling = setTimeout(() => {
      for (const b of this.blocks) void this.fit(b);
      this.changed();
    }, 250);
  }
  /** Whether the window's size is known yet. */
  private sized = false;
  /** Tells a program the window's size when it has another; one that must draw again is told two, as only a change makes it. */
  private async fit(b: Block): Promise<void> {
    const { job } = b;
    if (!this.sized || !job || !b.open || !going(b)) return;
    const tell = (lines: number) => this.machine.ask({ op: "type", job, text: `\u001b[8;${lines};${this.size.columns}t` }).catch(() => {});
    if (b.stale) {
      b.stale = false;
      await tell(this.size.lines - 1);
      await new Promise((r) => setTimeout(r, 300));
    } else if (b.screen.columns === this.size.columns && b.screen.lines === this.size.lines) return;
    b.screen.resize(this.size.columns, this.size.lines);
    this.changed();
    await tell(this.size.lines);
  }
  private settling?: ReturnType<typeof setTimeout>;

  /** To another of the programs that are going. */
  returnTo(b: Block): void {
    if (going(b) && b.open && b.job) this.live = b;
    this.changed();
  }

  /** The text it gave is on the clipboard. */
  copied(b: Block): void {
    b.screen.copied = null;
    this.changed();
  }
  /** The page it asked for is open. */
  opened(b: Block): void {
    b.screen.asked = null;
    this.changed();
  }

  async stop(b: Block): Promise<void> {
    if (!b.job) {
      // Not started yet: it never is.
      b.problem = "";
      return this.changed();
    }
    await this.machine.ask({ op: "stop", job: b.job }).catch((e: unknown) => (b.problem = said(e)));
    this.changed();
  }

  /** What ended is put away, as `clear` does. */
  clear(): void {
    this.past.push(...this.blocks.filter((b) => !going(b) && b.open).map((b) => b.command));
    this.blocks = this.blocks.filter(going);
    this.changed();
    void this.machine.ask({ op: "clear" }).catch(() => {});
  }

  /** The commands given here, the latest first, each once. */
  history(): string[] {
    return [...new Set([...this.past, ...this.blocks.filter((b) => b.open).map((b) => b.command)].reverse())];
  }

  /** Tab: the line with what could only follow filled in, and the choices when there are several. */
  async complete(line: string): Promise<{ line: string; options: string[] }> {
    const { word, options } = await this.machine.ask({ op: "complete", line });
    return completed(line, word, options);
  }
}

/** The note's terminals: one tab each. */
export class Terminals {
  all: Terminal[] = [];
  /** The one shown. */
  on: Terminal;
  version = 0;
  private told = new Set<() => void>();
  private size: { columns: number; lines: number; light?: boolean } | null = null;
  private closing = new Set<number>();
  private seen = false;

  constructor(private readonly machine: Machine) {
    this.on = this.add(1);
  }
  subscribe = (f: () => void) => {
    this.told.add(f);
    return () => void this.told.delete(f);
  };
  private changed = () => {
    this.version++;
    this.told.forEach((f) => f());
  };
  private add(tab: number): Terminal {
    const t = new Terminal(inTab(this.machine, tab), undefined, tab);
    if (this.size) t.resize(this.size.columns, this.size.lines, this.size.light);
    t.subscribe(this.changed);
    this.all = [...this.all, t].sort((a, b) => a.tab - b.tab);
    return t;
  }

  async look(): Promise<void> {
    const now = await this.machine.ask({ op: "jobs" });
    const others = now.tabs ?? [];
    const of = (tab: number) => now.jobs.filter((j) => (j.tab ?? 1) === tab);
    for (const { tab } of others) if (!this.closing.has(tab) && !this.all.some((t) => t.tab === tab)) this.add(tab);
    // The Assistant went to work in the one that was closed.
    if (!this.closing.has(1) && of(1).length && !this.all.some((t) => t.tab === 1)) this.add(1);
    for (const t of this.all) t.took({ ...now, jobs: of(t.tab), cwd: t.tab === 1 ? now.cwd : (others.find((o) => o.tab === t.tab)?.cwd ?? "") });
    if (!this.seen) {
      this.seen = true;
      // It opens where the last command was given; a first one with nothing in it isn't shown next to others.
      const last = now.jobs.at(-1)?.tab ?? others.at(-1)?.tab ?? 1;
      const first = this.all[0]!;
      if (others.length && !first.blocks.length && last !== 1 && placeName(first.cwd) === "~") this.all = this.all.slice(1);
      if (this.on.tab === 1) this.on = this.all.find((t) => t.tab === last) ?? this.all[0]!;
    }
    this.changed();
  }

  /** A new one, in the note's own folder. */
  open(): void {
    this.on = this.add(Math.max(1, ...this.closing, ...this.all.map((t) => t.tab)) + 1);
    this.changed();
  }
  show(t: Terminal): void {
    this.on = t;
    this.changed();
  }
  /** What runs in it ends. There is always one left. */
  async close(t: Terminal): Promise<void> {
    if (this.all.length < 2) return;
    const at = this.all.indexOf(t);
    this.all = this.all.filter((o) => o !== t);
    if (this.on === t) this.on = this.all[Math.max(0, at - 1)]!;
    t.close();
    this.closing.add(t.tab);
    this.changed();
    await this.machine.ask({ op: "clear", tab: t.tab, close: true }).finally(() => this.closing.delete(t.tab));
  }

  /** `light`: it is drawn on a light ground, which a program can ask. */
  resize(columns: number, lines: number, light?: boolean): void {
    this.size = { columns, lines, light };
    this.all.forEach((t) => t.resize(columns, lines, light));
  }
  /** Stops looking; what runs goes on. */
  leave(): void {
    this.all.forEach((t) => t.close());
  }
}

export function completed(line: string, word: string, options: string[]): { line: string; options: string[] } {
  if (!options.length || !line.endsWith(word)) return { line, options: [] };
  let same = options[0]!;
  for (const o of options) while (!o.startsWith(same)) same = same.slice(0, -1);
  const before = line.slice(0, line.length - word.length);
  const one = options.length === 1;
  return { line: before + (same.length >= word.length ? same : word) + (one && !same.endsWith("/") ? " " : ""), options: one ? [] : options };
}

const said = (e: unknown) => (e instanceof Error && e.message ? e.message : "The machine didn’t answer.");

/** What a key press sends to a program in a terminal; null when it is only text (or the browser's own). */
export function keyBytes(k: { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, app = false): string | null {
  if (k.metaKey) return null;
  const arrow = ({ ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D", Home: "H", End: "F" } as Record<string, string>)[k.key];
  const held = 1 + (k.shiftKey ? 1 : 0) + (k.altKey ? 2 : 0) + (k.ctrlKey ? 4 : 0);
  if (arrow) return held > 1 ? `\u001b[1;${held}${arrow}` : `\u001b${app ? "O" : "["}${arrow}`;
  const plain = ({ Enter: "\r", Tab: k.shiftKey ? "\u001b[Z" : "\t", Escape: "\u001b", Backspace: "\u007f", Delete: "\u001b[3~", Insert: "\u001b[2~", PageUp: "\u001b[5~", PageDown: "\u001b[6~", F1: "\u001bOP", F2: "\u001bOQ", F3: "\u001bOR", F4: "\u001bOS", F5: "\u001b[15~", F6: "\u001b[17~", F7: "\u001b[18~", F8: "\u001b[19~", F9: "\u001b[20~", F10: "\u001b[21~", F11: "\u001b[23~", F12: "\u001b[24~" } as Record<string, string>)[k.key];
  if (plain) return k.altKey ? `\u001b${plain}` : plain;
  if (k.key.length !== 1) return null;
  if (k.ctrlKey) {
    const c = k.key.toUpperCase().charCodeAt(0);
    return k.key === " " || k.key === "@" ? "\u0000" : c >= 64 && c < 96 ? String.fromCharCode(c & 31) : null;
  }
  return k.altKey ? `\u001b${k.key}` : null;
}

/** The program asks for something that shouldn't show while it is typed. */
export const asksSecret = (b: Block | null) => !!b && /(?:pass(?:word|phrase|code)|token|secret|api key|pin)[^\n:?]*[:?]\s*$/i.test(b.screen.text().slice(-300));

/** The address a sign-in in the browser ended on, meant for a program on the machine. */
export const isHandBack = (text: string) => /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+\/\S*[?&]\S*$/.test(text.trim());
/** Opens an address on the machine, to where it leads. */
const PASS_ON = "curl -sSL --max-redirs 5 -m 25 -o /dev/null -w";
/**
 * The sign-in a program waits for that will end on such an address: its page, and the port it listens on.
 * The page is taken from the link, which is whole even where the screen has no room for all of it, or else is the
 * one the program asked to have opened: what it then shows may be another way in, that ends with a code to paste.
 */
export function signInOf(b: Block | null): { page: string; port: number } | null {
  if (!b || !going(b)) return null;
  const links = linksOf(b);
  const { page: asked } = b.screen;
  const page = links.findLast(returnsTo) ?? (asked && returnsTo(asked) && (b.beside !== asked || links.some((l) => sameHost(l, asked))) ? asked : null);
  return page && page !== b.signedIn ? { page, port: returnsTo(page)! } : null;
}
/** The port on this computer that a sign-in's page ends at. */
const returnsTo = (page: string) => Number(/^https:\/\/.*(?:localhost|127\.0\.0\.1)(?::|%3A)(\d+)/i.exec(page)?.[1] ?? 0);
const linksOf = (b: Block) => b.screen.show().slice(-60).flatMap((l) => l.flatMap((r) => r.style.link ?? []));
const sameHost = (a: string, b: string) => a.split("/")[2] === b.split("/")[2];

/** A folder as said in few words: the note's own, a folder in it, or its path. */
export const placeName = (cwd: string) => cwd.replace(/^\/lab\/work\/[^/]+\/?/, "~/").replace(/^\/lab\/env\/[^/]+\/home/, "home").replace(/^~\/$/, "~");

/** What a tab is called: the program running in it, or the folder it is in. */
export const tabName = (t: Terminal) => (t.live ? t.live.command.trim().split("\n")[0]!.slice(0, 40) : ((placeName(t.cwd) || "~").split("/").filter(Boolean).at(-1) ?? "/"));

/** The command goes on in another line: an open quote, a line that ends in \ or |, a here-document without its end. */
export function unfinished(command: string): boolean {
  let quote = "";
  let plain = "";
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!;
    if (c === "\\" && quote !== "'") {
      if (i + 1 === command.length) return true;
      i++;
      plain += "x";
    } else if (quote) {
      if (c === quote) quote = "";
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "#" && /(^|\s)$/.test(plain)) {
      while (i + 1 < command.length && command[i + 1] !== "\n") i++;
    } else plain += c;
  }
  const here = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1/.exec(command);
  if (here) return !new RegExp(`\\n\\s*${here[2]}\\s*$`).test(command) && !new RegExp(`\\n\\s*${here[2]}\\s*\\n`).test(command);
  return !!quote || /(\||&&)\s*$/.test(plain);
}

/** One mark kept in the field a whole-screen program is typed in, so a phone's backspace always has something to take away. */
export const HELD = "\u200b";
/**
 * What a change of that field means to the program. A phone's keyboard changes words it has already given (a
 * correction, a suggestion, a swipe), so what went away is taken back first, then the new letters go.
 */
export function retyped(was: string, now: string): { back: string; text: string } {
  const [a, b] = [was, now].map((s) => [...s.replaceAll(HELD, "")]) as [string[], string[]];
  if (!a.length && !b.length) return { back: now.includes(HELD) ? "" : "\u007f", text: "" };
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  return { back: "\u007f".repeat(a.length - same), text: b.slice(same).join("").replace(/\r?\n/g, "\r") };
}
