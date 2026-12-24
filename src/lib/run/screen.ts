// A terminal's screen: what a program's output looks like once every code in it is obeyed (colours, lines
// redrawn in place, whole-screen programs such as vim and htop). Pure, and the same as the Android app's
// core/Screen.kt; tests/fixtures/screen.json holds both to it.

/** How a stretch of text looks. Colours: 0–255 a terminal colour, 0x1000000 + rgb an exact one; undefined the page's own. */
export interface TextStyle { fg?: number; bg?: number; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; inverse?: boolean; /** Written, but not to be seen. */ hidden?: boolean; /** The web address it opens. */ link?: string }
export interface Run { text: string; style: TextStyle }
/** One line as it reads: a long one the terminal had to break is one again. */
export type ScreenLine = Run[];

/** What is put away while the cursor is elsewhere (DECSC). */
interface Kept { x: number; y: number; style: TextStyle; sets: [boolean, boolean]; shifted: boolean; origin: boolean }
interface Row { ch: string[]; st: number[]; /** Goes on in the next row: broken only for lack of width. */ on: boolean }

const PLAIN: TextStyle = {};
const clamp = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v));
const START: Kept = { x: 0, y: 0, style: PLAIN, sets: [false, false], shifted: false, origin: false };
const HISTORY = 3_000;
/** Letters the line-drawing set stands for (borders in htop, dialog, tmux). */
const LINES: Record<string, string> = Object.fromEntries([..."_`abcdefghijklmnopqrstuvwxyz{|}~"].map((c, i) => [c, [..." ◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·"][i]!]));

/** The letters two cells wide: Unicode's own list (East Asian Width), as every terminal has it. */
const WIDE = "1100-115f 231a-231b 2329-232a 23e9-23ec 23f0 23f3 25fd-25fe 2614-2615 2648-2653 267f 2693 26a1 26aa-26ab 26bd-26be 26c4-26c5 26ce 26d4 26ea 26f2-26f3 26f5 26fa 26fd 2705 270a-270b 2728 274c 274e 2753-2755 2757 2795-2797 27b0 27bf 2b1b-2b1c 2b50 2b55 2e80-303e 3041-3247 3250-4dbf 4e00-a4c6 a960-a97c ac00-d7a3 f900-faff fe10-fe19 fe30-fe6b ff01-ff60 ffe0-ffe6 16fe0-1b2fb 1f004 1f0cf 1f18e 1f191-1f19a 1f200-1f320 1f32d-1f335 1f337-1f37c 1f37e-1f393 1f3a0-1f3ca 1f3cf-1f3d3 1f3e0-1f3f0 1f3f4 1f3f8-1f3fa 1f400-1f43e 1f440 1f442-1f4fc 1f4ff-1f53d 1f54b-1f54e 1f550-1f567 1f57a 1f595-1f596 1f5a4 1f5fb-1f64f 1f680-1f6c5 1f6cc 1f6d0-1f6d2 1f6d5-1f6df 1f6eb-1f6ec 1f6f4-1f6fc 1f7e0-1f7f0 1f90c-1f93a 1f93c-1f945 1f947-1f9ff 1fa70-1faf8 20000-3fffd"
  .split(" ").map((r) => r.split("-").map((h) => parseInt(h, 16))).flatMap(([a, b = a]) => [a!, b!]);
const JOINED = /^[\p{Mn}\p{Me}\p{Cf}\u{1160}-\u{11ff}\u{1f3fb}-\u{1f3ff}]$/u;
const widths = new Map<number, number>();

/** Cells a character takes: 0 joined to the one before, 2 for wide ones, 1 for the rest. */
export function cells(cp: number): number {
  if (cp < 0x300) return 1;
  let w = widths.get(cp);
  if (w === undefined) {
    let [a, b] = [0, WIDE.length / 2];
    while (a < b) {
      const m = (a + b) >> 1;
      if (WIDE[m * 2 + 1]! < cp) a = m + 1;
      else b = m;
    }
    widths.set(cp, (w = JOINED.test(String.fromCodePoint(cp)) ? 0 : cp >= (WIDE[a * 2] ?? Infinity) ? 2 : 1));
  }
  return w;
}

const ADDRESS = /https?:\/\/[^\s"'<>`]+/g;
const REST = /^[\w\-.~:/?#[\]@!$&()*+,;=%]+$/;
const wide = (text: string) => [...text].reduce((n, c) => n + cells(c.codePointAt(0)!), 0);

/**
 * The addresses in what was printed, as links. A program that breaks its own lines (Rich, Ink) breaks a long
 * address too: one that ends at the last column goes on in a next line that has nothing else.
 */
function linked(lines: ScreenLine[], columns: number): ScreenLine[] {
  const out = lines.slice();
  const words = (i: number) => lines[i]!.map((r) => r.text).join("");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]!.some((r) => r.text.includes("://"))) continue;
    const text = words(i);
    for (const m of text.matchAll(ADDRESS)) {
      const parts = [{ line: i, from: m.index, text: m[0] }];
      if (m.index + m[0].length === text.length) {
        for (let k = i, last = text; k + 1 < lines.length && last && wide(last) % columns === 0; ) {
          last = words(++k);
          const rest = last.trimEnd();
          if (!REST.test(rest) || rest.includes("://")) break;
          parts.push({ line: k, from: 0, text: rest });
        }
      }
      const url = parts.map((p) => p.text).join("").replace(/[.,;:!?)\]}]+$/, "");
      let left = url.length;
      for (const p of parts) {
        out[p.line] = marked(out[p.line]!, p.from, p.from + Math.min(left, p.text.length), url);
        left -= p.text.length;
        if (left <= 0) break;
      }
    }
  }
  return out;
}
/** A line with its letters `from`–`to` linking to `url`, where they don't link already. */
function marked(line: ScreenLine, from: number, to: number, url: string): ScreenLine {
  let at = 0;
  return line.flatMap((r) => {
    const a = Math.max(0, from - at);
    const b = Math.min(r.text.length, to - at);
    at += r.text.length;
    if (a >= b || r.style.link) return [r];
    return [{ ...r, text: r.text.slice(0, a) }, { text: r.text.slice(a, b), style: { ...r.style, link: url } }, { ...r, text: r.text.slice(b) }].filter((p) => p.text);
  });
}

/** Where a drawing begins and ends, and what a program asks and waits to be answered. */
const [DRAWS, DRAWN] = ["\u001b[?2026h", "\u001b[?2026l"];
const ASKS = /\u001b\[[?>=]?[\d;]*(?:n|c|\$p)/;

export class Screen {
  private styles: TextStyle[] = [PLAIN];
  private known = new Map<string, number>([["{}", 0]]);
  private past: Row[] = [];
  private rows: Row[] = [];
  /** Where the next letter goes. At `columns` the line is full: it goes on the next one, unless the cursor moves first. */
  private x = 0;
  private y = 0;
  private style: TextStyle = PLAIN;
  private st = 0;
  private top = 0;
  private bottom: number;
  private kept: Kept = START;
  private main: { rows: Row[]; x: number; y: number; style: TextStyle; kept: Kept } | null = null;
  /** The two sets of letters a program can have at hand, whether each is the line-drawing one, and which is in use. */
  private sets: [boolean, boolean] = [false, false];
  private shifted = false;
  /** Lines are counted from the top of the part that scrolls. */
  private origin = false;
  private wraps = true;
  private inserts = false;
  private stops: boolean[] = [];
  /** The last letter written, for a program that asks for more of it; empty once anything else came. */
  private again = "";
  private left = "";
  /** Where the cursor is, for a program that asked: to be typed back. The rest that programs ask is answered where they run. */
  replies = "";
  /** The arrow keys are asked for in their other form (vim, less). */
  appKeys = false;
  /** Pasted text is asked to be marked as pasted. */
  marksPaste = false;
  cursorShown = true;
  /** The program hears of the mouse: every click and turn of the wheel is its own to answer. */
  mouse = false;
  private mouseWords = false;
  /** Where it doesn't, the wheel is arrow keys to a program that has the whole screen, unless it said not to. */
  private wheelKeys = true;
  /** Text it put on the clipboard (OSC 52), until that is done. */
  copied: string | null = null;
  /** The page the program asked to have opened (the machine's `open`, pv_get.sh), until it is. */
  asked: string | null = null;
  /** The last page it asked for, opened or not: a sign-in may end there. */
  page: string | null = null;
  /** What is written now links here (OSC 8). */
  private href: string | null = null;

  columns: number;
  lines: number;

  constructor(columns = 80, lines = 24) {
    this.columns = columns;
    this.lines = lines;
    this.rows = Array.from({ length: lines }, () => this.blank());
    this.bottom = lines - 1;
  }

  /** A whole-screen program is on: it draws the screen itself, and wants each key as it is pressed. */
  get whole(): boolean { return this.main !== null; }
  get cursor(): { row: number; column: number } { return { row: this.y, column: Math.min(this.x, this.columns - 1) }; }

  /** What `lines` turns of the wheel (up: less than 0) over a cell send the program; null: the wheel isn't its own. */
  wheel(lines: number, row = this.y, column = 0): string | null {
    const n = Math.min(Math.abs(lines), 200);
    if (this.mouse) return this.button(lines < 0 ? 64 : 65, row, column).repeat(n);
    if (this.whole && this.wheelKeys) return `\u001b${this.appKeys ? "O" : "["}${lines < 0 ? "A" : "B"}`.repeat(n);
    return null;
  }
  /** What a click on a cell sends the program; null: it doesn't hear of clicks. */
  click(row: number, column: number): string | null {
    return this.mouse ? this.button(0, row, column) + this.button(0, row, column, true) : null;
  }
  private button(what: number, row: number, column: number, up = false): string {
    const [x, y] = [clamp(column, 0, this.columns - 1) + 1, clamp(row, 0, this.lines - 1) + 1];
    return this.mouseWords ? `\u001b[<${what};${x};${y}${up ? "m" : "M"}` : `\u001b[M${[up ? 3 : what, x, y].map((v) => String.fromCharCode(32 + Math.min(v, 94))).join("")}`;
  }

  private blank(): Row { return { ch: Array<string>(this.columns).fill(" "), st: Array<number>(this.columns).fill(this.erased()), on: false }; }
  /** What is erased keeps the background being written with. */
  private erased(): number { return this.style?.bg === undefined ? 0 : this.intern({ bg: this.style.bg }); }
  private intern(s: TextStyle): number {
    const key = JSON.stringify(s, ["fg", "bg", "bold", "dim", "italic", "underline", "strike", "inverse", "hidden", "link"]);
    let i = this.known.get(key);
    if (i === undefined) {
      i = this.styles.push(s) - 1;
      this.known.set(key, i);
    }
    return i;
  }

  /** How often a drawing has been waited for that hasn't ended. */
  private waits = 0;
  /**
   * What the program printed next. One that says where a drawing begins and ends (mode 2026) is shown it
   * whole, never half: the start of one waits here for its end, unless the end doesn't come or the program
   * asks something in it. `last`: nothing more comes.
   */
  feed(text: string, last = false): void {
    const s = this.left + text;
    this.left = "";
    if (text.includes(DRAWN)) this.waits = 0;
    const from = s.lastIndexOf(DRAWS);
    const waits = !last && from >= 0 && !s.includes(DRAWN, from) && s.length - from < 400_000 && !ASKS.test(s.slice(from)) && ++this.waits < 4;
    this.eat(waits ? s.slice(0, from) : s);
    if (waits) this.left += s.slice(from);
  }

  private eat(s: string): void {
    let i = 0;
    while (i < s.length) {
      const c = s[i]!;
      if (c === "\u001b") {
        const n = this.escape(s, i);
        if (n < 0) {
          // The rest of the code hasn't come yet. One that never ends is dropped.
          if (s.length - i < 4_096) this.left = s.slice(i);
          return;
        }
        if (s[n - 1] !== "b") this.again = "";
        i = n;
        continue;
      }
      if (c < " " || c === "\u007f") {
        this.control(c);
        this.again = "";
        i++;
        continue;
      }
      const cp = s.codePointAt(i)!;
      if (cp >= 0xd800 && cp <= 0xdbff && i + 1 === s.length) {
        this.left = c;
        return;
      }
      const ch = String.fromCodePoint(cp);
      i += ch.length;
      const w = cells(cp);
      if (w) this.again = this.sets[+this.shifted as 0 | 1] ? (LINES[ch] ?? ch) : ch;
      this.put(w ? this.again : ch, w);
    }
  }

  private put(ch: string, w: number): void {
    if (w === 0) {
      const row = this.rows[this.y]!;
      const at = row.ch[this.x - 1] === "" ? this.x - 2 : this.x - 1;
      if (at >= 0 && row.ch[at]!.length < 60) row.ch[at] += ch;
      return;
    }
    if (this.x + w > this.columns) {
      if (this.wraps) {
        if (this.x < this.columns) {
          this.part(this.rows[this.y]!, this.x, this.st);
          this.rows[this.y]!.ch[this.x] = " ";
          this.rows[this.y]!.st[this.x] = this.st;
        }
        this.rows[this.y]!.on = true;
        this.x = 0;
        this.down();
      } else {
        this.x = this.columns - 1;
        if (w === 2) return;
      }
    }
    if (this.inserts) this.shift(w);
    const row = this.rows[this.y]!;
    this.part(row, this.x, this.st);
    this.part(row, this.x + w, this.st);
    row.ch[this.x] = ch;
    row.st[this.x] = this.st;
    if (w === 2) {
      row.ch[this.x + 1] = "";
      row.st[this.x + 1] = this.st;
    }
    this.x += w;
  }
  /** A wide letter cut in two at `x` is gone. */
  private part(row: Row, x: number, st = this.erased()): void {
    if (row.ch[x] !== "") return;
    row.ch[x] = row.ch[x - 1] = " ";
    row.st[x] = row.st[x - 1] = st;
  }
  /** Room for `n` more at the cursor: what follows moves on, and off the end of the line. */
  private shift(n: number): void {
    const row = this.rows[this.y]!;
    const k = Math.min(n, this.columns - this.x);
    this.part(row, this.x);
    this.part(row, this.columns - k);
    row.ch.splice(this.x, 0, ...Array<string>(k).fill(" "));
    row.st.splice(this.x, 0, ...Array<number>(k).fill(this.erased()));
    row.ch.length = row.st.length = this.columns;
  }

  private control(c: string): void {
    if (c === "\n" || c === "\u000b" || c === "\u000c") {
      this.rows[this.y]!.on = false;
      this.down();
      this.go(this.x, this.y);
    } else if (c === "\r") this.go(0, this.y);
    else if (c === "\b") this.go(this.cursor.column - 1, this.y);
    else if (c === "\t") this.tab(1);
    else if (c === "\u000e") this.shifted = true;
    else if (c === "\u000f") this.shifted = false;
  }
  /** To the next place a tab stops at, or the one before (`way` -1). */
  private tab(way: 1 | -1): void {
    if (way > 0 && this.x >= this.columns) return;
    let x = this.cursor.column + way;
    while (x > 0 && x < this.columns - 1 && !(this.stops[x] ?? x % 8 === 0)) x += way;
    this.go(x, this.y);
  }

  private go(x: number, y: number): void {
    this.x = clamp(x, 0, this.columns - 1);
    this.y = clamp(y, 0, this.lines - 1);
  }
  /** To a place the program names. */
  private to(x: number, y: number): void {
    this.go(x, this.origin ? clamp(y + this.top, this.top, this.bottom) : y);
  }

  private down(): void {
    if (this.y === this.bottom) this.scroll(1);
    else if (this.y < this.lines - 1) this.y++;
  }

  private scroll(n: number, from = this.top): void {
    for (let i = Math.min(Math.abs(n), this.bottom - from + 1); i > 0; i--) {
      if (n > 0) {
        const [gone] = this.rows.splice(from, 1);
        this.rows.splice(this.bottom, 0, this.blank());
        if (from === 0 && !this.main) {
          this.past.push(gone!);
          if (this.past.length > HISTORY + 500) this.past.splice(0, 500);
        }
      } else {
        this.rows.splice(this.bottom, 1);
        this.rows.splice(from, 0, this.blank());
      }
    }
  }

  private erase(y: number, from: number, to: number): void {
    const row = this.rows[y]!;
    const st = this.erased();
    to = Math.min(to, this.columns);
    this.part(row, from);
    this.part(row, to);
    for (let x = from; x < to; x++) {
      row.ch[x] = " ";
      row.st[x] = st;
    }
    if (to === this.columns) row.on = false;
  }

  /** Obeys the code at `i`; where it ends, or -1 when it hasn't all come. */
  private escape(s: string, i: number): number {
    const kind = s[i + 1];
    if (kind === undefined) return -1;
    if (kind === "[") {
      let j = i + 2;
      while (j < s.length && s[j]! >= " " && s[j]! <= "?") j++;
      if (j >= s.length) return -1;
      this.csi(s.slice(i + 2, j), s[j]!);
      return j + 1;
    }
    if (kind === "]" || kind === "P" || kind === "_" || kind === "^" || kind === "X") {
      for (let j = i + 2; j < s.length; j++) {
        if (s[j] !== "\u0007" && s[j] !== "\u001b") continue;
        if (s[j] === "\u001b" && j + 1 >= s.length) return -1;
        if (kind === "]") this.told(s.slice(i + 2, j));
        return s[j] === "\u0007" ? j + 1 : s[j + 1] === "\\" ? j + 2 : j;
      }
      return -1;
    }
    if (kind === "(" || kind === ")" || kind === "*" || kind === "+" || kind === "#" || kind === "%" || kind === " ") {
      if (s[i + 2] === undefined) return -1;
      if (kind === "(") this.sets[0] = s[i + 2] === "0";
      if (kind === ")") this.sets[1] = s[i + 2] === "0";
      if (kind === "#" && s[i + 2] === "8") {
        for (const r of this.rows) [r.ch, r.st, r.on] = [r.ch.map(() => "E"), r.st.map(() => 0), false];
        this.go(0, 0);
      }
      return i + 3;
    }
    if (kind === "7") this.keep();
    else if (kind === "8") this.restore();
    else if (kind === "H") this.stops[this.cursor.column] = true;
    else if (kind === "D") {
      this.down();
      this.go(this.x, this.y);
    } else if (kind === "E") {
      this.x = 0;
      this.down();
    } else if (kind === "M") {
      if (this.y === this.top) this.scroll(-1);
      this.go(this.x, this.y - (this.y === this.top ? 0 : 1));
    } else if (kind === "c") this.reset();
    return i + 2;
  }

  /** Said to the terminal itself: a link's address, a page to open, or text for the clipboard. */
  private told(said: string): void {
    if (said.startsWith("52;")) {
      const text = decoded(said.slice(said.indexOf(";", 3) + 1));
      if (text) this.copied = text;
      return;
    }
    const m = /^(?:8;[^;]*;|(777;open(?:ed)?;))(.*)$/s.exec(said);
    if (!m) return;
    const url = /^https?:\/\/[^\s\u0000-\u001f]+$/.test(m[2]!) ? m[2]! : null;
    if (m[1]) {
      if (!url) return;
      this.page = url;
      if (m[1] === "777;open;") this.asked = url; // else it is open already (the phone's own Linux)
    } else {
      this.href = url;
      this.wear(this.style);
    }
  }

  private keep(): void {
    this.kept = { x: this.x, y: this.y, style: this.style, sets: [...this.sets], shifted: this.shifted, origin: this.origin };
  }
  private restore(): void {
    const k = this.kept;
    [this.sets, this.shifted, this.origin] = [[...k.sets], k.shifted, k.origin];
    this.go(k.x, k.y);
    this.wear(k.style);
  }
  private wear(style: TextStyle): void {
    this.style = style;
    this.st = this.intern(this.href ? { ...style, link: this.href } : style);
  }
  /** As it was at first, but for what is written on it. */
  private soften(): void {
    this.wear(PLAIN);
    this.top = 0;
    this.bottom = this.lines - 1;
    this.sets = [false, false];
    this.shifted = this.origin = this.inserts = this.appKeys = false;
    this.wraps = this.cursorShown = true;
    this.kept = START;
  }
  private reset(): void {
    this.href = null;
    this.soften();
    this.main = null;
    this.past = [];
    this.rows = Array.from({ length: this.lines }, () => this.blank());
    this.stops = [];
    this.marksPaste = this.mouse = this.mouseWords = false;
    this.wheelKeys = true;
    this.go(0, 0);
  }

  private csi(body: string, end: string): void {
    const mark = /^[<=>?]/.exec(body)?.[0] ?? "";
    const inner = /[ -/]+$/.exec(body)?.[0] ?? "";
    const nums = body.slice(mark.length, body.length - inner.length).split(/[;:]/).map((v) => (v === "" ? -1 : Math.min(9_999, parseInt(v, 10) || 0)));
    const n = (i = 0, none = 1) => Math.max(nums[i] === undefined || nums[i]! < 0 ? none : nums[i]!, none === 1 ? 1 : 0);
    if (inner === "!" && end === "p") return this.soften();
    if (inner) return;
    if (mark === "?" && (end === "h" || end === "l")) return nums.forEach((v) => this.mode(v, end === "h"));
    if (mark) return;
    const row = this.rows[this.y]!;
    switch (end) {
      case "A": case "F": return this.go(end === "F" ? 0 : this.x, Math.max(this.y >= this.top ? this.top : 0, this.y - n()));
      case "e": return this.go(this.x, this.y + n());
      case "B": case "E": return this.go(end === "E" ? 0 : this.x, Math.min(this.y <= this.bottom ? this.bottom : this.lines - 1, this.y + n()));
      case "C": case "a": return this.go(this.cursor.column + n(), this.y);
      case "D": return this.go(this.cursor.column - n(), this.y);
      case "G": case "`": return this.go(n() - 1, this.y);
      case "H": case "f": return this.to(n(1) - 1, n(0) - 1);
      case "d": return this.to(this.x, n() - 1);
      case "I": case "Z":
        for (let i = Math.min(n(), this.columns); i > 0; i--) this.tab(end === "I" ? 1 : -1);
        return;
      case "g":
        if (n(0, 0) === 0) this.stops[this.cursor.column] = false;
        if (n(0, 0) === 3) this.stops = Array<boolean>(1_000).fill(false);
        return;
      case "b":
        if (this.again) for (let i = Math.min(n(), this.columns * this.lines); i > 0; i--) this.put(this.again, cells(this.again.codePointAt(0)!));
        return;
      case "h": case "l":
        if (nums.includes(4)) this.inserts = end === "h";
        return;
      case "J": {
        const what = n(0, 0);
        if (what === 0) this.erase(this.y, this.x, this.columns);
        if (what === 1) this.erase(this.y, 0, this.x + 1);
        for (let y = 0; y < this.lines; y++) if (what === 2 || (what === 0 && y > this.y) || (what === 1 && y < this.y)) this.erase(y, 0, this.columns);
        if (what === 3) this.past = [];
        return;
      }
      case "K": {
        const what = n(0, 0);
        if (what < 3) this.erase(this.y, what === 0 ? this.x : 0, what === 1 ? this.x + 1 : this.columns);
        return;
      }
      case "X":
        this.go(this.x, this.y);
        return this.erase(this.y, this.x, this.x + n());
      case "P": case "@": {
        this.go(this.x, this.y);
        if (end === "@") return this.shift(n());
        const k = Math.min(n(), this.columns - this.x);
        this.part(row, this.x);
        this.part(row, this.x + k);
        row.ch.splice(this.x, k);
        row.st.splice(this.x, k);
        row.ch.push(...Array<string>(k).fill(" "));
        row.st.push(...Array<number>(k).fill(this.erased()));
        return;
      }
      case "L": case "M":
        this.go(this.x, this.y);
        if (this.y >= this.top && this.y <= this.bottom) {
          // Lines taken out here are gone, not history.
          const from = this.y;
          for (let i = Math.min(n(), this.bottom - from + 1); i > 0; i--) {
            this.rows.splice(end === "M" ? from : this.bottom, 1);
            this.rows.splice(end === "M" ? this.bottom : from, 0, this.blank());
          }
          this.x = 0;
        }
        return;
      case "S": return this.scroll(n());
      case "T": return this.scroll(-n());
      case "r": {
        const a = n(0) - 1;
        const b = Math.min(this.lines, n(1, 0) || this.lines) - 1;
        if (a < b) {
          this.top = a;
          this.bottom = b;
          this.to(0, 0);
        }
        return;
      }
      case "s": return this.keep();
      case "u": return this.restore();
      case "n":
        if (nums[0] === 6) this.replies += `\u001b[${this.y - (this.origin ? this.top : 0) + 1};${this.cursor.column + 1}R`;
        return;
      case "m": return this.sgr(body);
    }
  }

  private mode(v: number, on: boolean): void {
    if (v === 1) this.appKeys = on;
    else if (v === 6) {
      this.origin = on;
      this.to(0, 0);
    } else if (v === 7) this.wraps = on;
    else if (v === 25) this.cursorShown = on;
    else if (v === 1000 || v === 1002 || v === 1003) this.mouse = on;
    else if (v === 1006) this.mouseWords = on;
    else if (v === 1007) this.wheelKeys = on;
    else if (v === 1048) {
      if (on) this.keep();
      else this.restore();
    } else if (v === 2004) this.marksPaste = on;
    else if (v === 47 || v === 1047 || v === 1049) {
      if (on && !this.main) {
        this.main = { rows: this.rows, x: this.x, y: this.y, style: this.style, kept: this.kept };
        this.kept = START;
        this.rows = Array.from({ length: this.lines }, () => this.blank());
      } else if (!on && this.main) {
        const { rows, x, y, style, kept } = this.main;
        this.main = null;
        [this.rows, this.kept] = [rows, kept];
        if (v === 1049) {
          this.go(x, y);
          this.wear(style);
        }
        this.appKeys = false;
        this.cursorShown = true;
      } else if (v === 1049) return on ? this.keep() : this.restore();
      this.top = 0;
      this.bottom = this.lines - 1;
    }
  }

  /** How what follows looks. A part can have parts of its own (38:2::r:g:b, 4:3), or take the ones after it (38;2;r;g;b). */
  private sgr(body: string): void {
    const all = body.split(";").map((p) => p.split(":").map((v) => Math.min(9_999, parseInt(v, 10) || 0)));
    let s: TextStyle = { ...this.style };
    for (let i = 0; i < all.length; i++) {
      const part = all[i]!;
      const v = part[0]!;
      if (v === 0) s = {};
      else if (v === 1) s.bold = true;
      else if (v === 2) s.dim = true;
      else if (v === 3) s.italic = true;
      else if (v === 4 && part[1] === 0) delete s.underline;
      else if (v === 4 || v === 21) s.underline = true;
      else if (v === 7) s.inverse = true;
      else if (v === 8) s.hidden = true;
      else if (v === 9) s.strike = true;
      else if (v === 22) { delete s.bold; delete s.dim; }
      else if (v === 23) delete s.italic;
      else if (v === 24) delete s.underline;
      else if (v === 27) delete s.inverse;
      else if (v === 28) delete s.hidden;
      else if (v === 29) delete s.strike;
      else if (v >= 30 && v <= 37) s.fg = v - 30;
      else if (v >= 90 && v <= 97) s.fg = v - 82;
      else if (v === 39) delete s.fg;
      else if (v >= 40 && v <= 47) s.bg = v - 40;
      else if (v >= 100 && v <= 107) s.bg = v - 92;
      else if (v === 49) delete s.bg;
      else if (v === 38 || v === 48 || v === 58) {
        const own = part.length > 1;
        const of = own ? part.slice(1) : all.slice(i + 1, i + 5).map((p) => p[0]!);
        const at = (k: number) => clamp(of[k] ?? 0, 0, 255);
        let c: number;
        if (of[0] === 5) c = at(1);
        else if (of[0] === 2) c = 0x1000000 + (own && of.length > 4 ? [2, 3, 4] : [1, 2, 3]).reduce((n, k) => n * 256 + at(k), 0);
        else break;
        if (!own) i += of[0] === 5 ? 2 : 4;
        if (v === 38) s.fg = c;
        if (v === 48) s.bg = c;
      }
    }
    this.wear(s);
  }

  /** The terminal is another size now (the window, a phone turned): lines are broken anew, and the cursor stays by its letter. */
  resize(columns: number, lines: number): void {
    if (columns === this.columns && lines === this.lines) return;
    const old = this.columns;
    const under = this.main ?? { rows: this.rows, x: this.x, y: this.y };
    const at = under.x;
    const drawn = this.main ? this.rows : null;
    let last = under.rows.length - 1;
    while (last > under.y && under.rows[last]!.ch.every((c, x) => c === " " && under.rows[last]!.st[x] === 0)) last--;
    const all = [...this.past, ...under.rows.slice(0, last + 1)];
    const row = this.past.length + under.y;
    this.columns = columns;
    this.lines = lines;
    const style = this.style;
    this.wear(PLAIN);
    const made: Row[] = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i < all.length; i++) {
      const from = i;
      while (all[i]!.on && i + 1 < all.length) i++;
      const part = all.slice(from, i + 1);
      const ch = part.flatMap((r) => r.ch);
      const st = part.flatMap((r) => r.st);
      const caret = row >= from && row <= i ? (row - from) * old + at : -1;
      let end = ch.length;
      while (end > Math.max(caret, 0) && ch[end - 1] === " " && st[end - 1] === 0) end--;
      let k = 0;
      do {
        let to = Math.min(k + columns, end);
        if (to < end && ch[to] === "" && to > k + 1) to--; // a wide letter goes whole to the next line
        const r = this.blank();
        for (let j = k; j < to; j++) {
          r.ch[j - k] = ch[j]!;
          r.st[j - k] = st[j]!;
        }
        r.on = to < end;
        if (caret >= k && (caret < to || to === end)) {
          x = Math.min(caret - k, columns - 1);
          y = made.length;
        }
        made.push(r);
        k = to;
      } while (k < end);
    }
    const first = Math.max(0, Math.min(made.length - lines, y));
    this.past = made.slice(0, first);
    const rows = made.slice(first, first + lines);
    while (rows.length < lines) rows.push(this.blank());
    if (drawn) {
      // The program draws its own screen again as soon as it hears of the new size.
      this.main = { ...this.main!, rows, x, y: y - first };
      const shown = drawn.slice(0, lines).map((r) => {
        const n = this.blank();
        for (let j = 0; j < Math.min(old, columns); j++) {
          n.ch[j] = r.ch[j]!;
          n.st[j] = r.st[j]!;
        }
        return n;
      });
      while (shown.length < lines) shown.push(this.blank());
      this.rows = shown;
      this.go(this.x, this.y);
    } else {
      this.rows = rows;
      this.go(x, y - first);
    }
    this.top = 0;
    this.bottom = lines - 1;
    this.wear(style);
  }

  private line(rows: Row[], caret = -1): ScreenLine {
    const out: Run[] = [];
    let last = -1;
    let at = 0;
    for (const [k, r] of rows.entries()) {
      // The spaces after what was written aren't part of it, unless they are coloured, or the line goes on.
      let end = this.columns;
      if (k === rows.length - 1) while (end > 0 && r.ch[end - 1] === " " && r.st[end - 1] === 0) end--;
      if (caret >= at) end = Math.max(end, Math.min(this.columns, caret - at + 1));
      for (let x = 0; x < end; x++) {
        const st = r.st[x]!;
        const here = caret === at + x;
        if (st !== last || here) out.push({ text: "", style: here ? { ...this.styles[st]!, inverse: !this.styles[st]!.inverse } : this.styles[st]! });
        last = here ? -1 : st;
        out[out.length - 1]!.text += this.styles[st]!.hidden && r.ch[x] ? " " : r.ch[x]!;
      }
      at += this.columns;
    }
    return out;
  }

  /** Every line there is to see, earlier ones first; `caret`: with the cursor drawn, for a program that waits. */
  show(caret = false): ScreenLine[] {
    const drawn = caret && this.cursorShown;
    const column = this.cursor.column;
    if (this.main) return linked(this.rows.map((r, y) => this.line([r], drawn && y === this.y ? column : -1)), this.columns);
    let last = this.rows.length - 1;
    while (last >= 0 && (!drawn || last !== this.y) && this.rows[last]!.ch.every((c, x) => c === " " && this.rows[last]!.st[x] === 0)) last--;
    const all = [...this.past.slice(-HISTORY), ...this.rows.slice(0, last + 1)];
    const caretRow = all.length - (last + 1) + this.y;
    const out: ScreenLine[] = [];
    for (let i = 0; i < all.length; i++) {
      const from = i;
      while (all[i]!.on && i + 1 < all.length) i++;
      out.push(this.line(all.slice(from, i + 1), drawn && caretRow >= from && caretRow <= i ? (caretRow - from) * this.columns + column : -1));
    }
    return linked(out, this.columns);
  }

  /** For a view with less room than a whole-screen program: the row being typed in (-1: none is shown), and the last with anything on it. */
  get places(): { caret: number; last: number } {
    let last = this.rows.length - 1;
    while (last > 0 && this.rows[last]!.ch.every((c, x) => c === " " && this.rows[last]!.st[x] === 0)) last--;
    return { caret: this.cursorShown ? this.y : -1, last };
  }

  /** What stands out on the screen (the row a menu is on, a button), for a reader of its plain words. */
  get highlighted(): string[] {
    return this.show()
      .slice(-this.lines)
      .flatMap((l) => {
        const parts: string[] = [""];
        for (const r of l) {
          if (r.style.inverse || r.style.bg) parts[parts.length - 1] += r.text;
          else if (parts.at(-1)) parts.push("");
        }
        return parts.map((p) => p.trim()).filter((p) => /[\p{L}\p{N}]/u.test(p));
      });
  }
  /** Where these words are on the screen now, for a click on them; null: they aren't. */
  find(words: string): { row: number; column: number } | null {
    for (const [row, r] of this.rows.entries()) {
      const at = words ? r.ch.join("").indexOf(words) : -1;
      if (at < 0) continue;
      let [column, n] = [0, 0];
      while (n + r.ch[column]!.length <= at) n += r.ch[column++]!.length;
      return { row, column };
    }
    return null;
  }

  /** The same as plain words. */
  text(): string { return this.show().map((l) => l.map((r) => r.text).join("")).join("\n"); }
}

/** Text as programs send it for the clipboard (base64); empty when it isn't that. */
function decoded(said: string): string {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(said), (c) => c.charCodeAt(0)));
  } catch {
    return "";
  }
}

/** A whole output as it reads. `columns` as wide as its terminal was; without one it is never broken. */
export function screenOf(raw: string, columns?: number, lines?: number): Screen {
  // Without a terminal nothing moves the cursor up past what it wrote, and \n alone begins a new line.
  const s = new Screen(columns ?? 400, lines ?? 50);
  s.feed(columns ? raw : raw.replace(/\r?\n/g, "\r\n"), true);
  return s;
}
