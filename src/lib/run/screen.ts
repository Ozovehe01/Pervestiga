// A terminal's screen: what a program's output looks like once every code in it is obeyed (colours, lines
// redrawn in place, whole-screen programs such as vim and htop). Pure, and the same as the Android app's
// core/Screen.kt; tests/fixtures/screen.json holds both to it.

/** How a stretch of text looks. Colours: 0–255 a terminal colour, 0x1000000 + rgb an exact one; undefined the page's own. */
export interface TextStyle { fg?: number; bg?: number; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; inverse?: boolean; /** The web address it opens. */ link?: string }
export interface Run { text: string; style: TextStyle }
/** One line as it reads: a long one the terminal had to break is one again. */
export type ScreenLine = Run[];

interface Row { ch: string[]; st: number[]; /** Goes on in the next row: broken only for lack of width. */ on: boolean }

const PLAIN: TextStyle = {};
const HISTORY = 3_000;
/** Letters the line-drawing set stands for (borders in htop, dialog, tmux). */
const LINES: Record<string, string> = Object.fromEntries([..."`afgjklmnopqrstuvwxyz{|}~"].map((c, i) => [c, [..."◆▒°±┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·"][i]!]));

/** Cells a character takes: 0 joined to the one before, 2 for wide ones, 1 for the rest. */
export function cells(cp: number): number {
  if (cp < 0x300) return 1;
  if (cp <= 0x36f || cp === 0x200d || cp === 0x200b || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x1ab0 && cp <= 0x1aff) || (cp >= 0x20d0 && cp <= 0x20ff) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return 0;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x1f680 && cp <= 0x1f6ff) || (cp >= 0x1f900 && cp <= 0x1f9ff) || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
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
  private x = 0;
  private y = 0;
  /** The last column was written: the next letter goes on the next line. */
  private full = false;
  private style: TextStyle = PLAIN;
  private st = 0;
  private top = 0;
  private bottom: number;
  private kept = { x: 0, y: 0, style: PLAIN };
  private main: { rows: Row[]; x: number; y: number } | null = null;
  private drawing = false;
  private left = "";
  /** What the program asked the terminal (where the cursor is, what it is), for whoever runs it to type back. */
  replies = "";
  /** The arrow keys are asked for in their other form (vim, less). */
  appKeys = false;
  /** Pasted text is asked to be marked as pasted. */
  marksPaste = false;
  cursorShown = true;
  /** The page the program asked to have opened (the machine's `open`, pv_get.sh), until it is. */
  asked: string | null = null;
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
  get cursor(): { row: number; column: number } { return { row: this.y, column: this.x }; }

  private blank(): Row { return { ch: Array<string>(this.columns).fill(" "), st: Array<number>(this.columns).fill(this.erased()), on: false }; }
  /** What is erased keeps the background being written with. */
  private erased(): number { return this.style?.bg === undefined ? 0 : this.intern({ bg: this.style.bg }); }
  private intern(s: TextStyle): number {
    const key = JSON.stringify(s, ["fg", "bg", "bold", "dim", "italic", "underline", "inverse", "link"]);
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
        i = n;
        continue;
      }
      if (c < " " || c === "\u007f") {
        this.control(c);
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
      this.put(this.drawing ? (LINES[ch] ?? ch) : ch, cells(cp));
    }
  }

  private put(ch: string, w: number): void {
    if (w === 0) {
      const at = this.full ? this.x : this.x - 1;
      const row = this.rows[this.y]!;
      const k = row.ch[at] === "" ? at - 1 : at;
      if (k >= 0) row.ch[k] += ch;
      return;
    }
    if (this.full || this.x + w > this.columns) {
      this.rows[this.y]!.on = true;
      this.x = 0;
      this.full = false;
      this.down();
    }
    const row = this.rows[this.y]!;
    row.ch[this.x] = ch;
    row.st[this.x] = this.st;
    if (w === 2) {
      row.ch[this.x + 1] = "";
      row.st[this.x + 1] = this.st;
    }
    if (this.x + w >= this.columns) {
      this.x = this.columns - 1;
      this.full = true;
    } else this.x += w;
  }

  private control(c: string): void {
    if (c === "\n" || c === "\u000b" || c === "\u000c") {
      this.rows[this.y]!.on = false;
      this.full = false;
      this.down();
    } else if (c === "\r") this.go(0, this.y);
    else if (c === "\b") this.go(this.x - 1, this.y);
    else if (c === "\t") this.go(Math.min(this.columns - 1, (Math.floor(this.x / 8) + 1) * 8), this.y);
    else if (c === "\u000e") this.drawing = true;
    else if (c === "\u000f") this.drawing = false;
  }

  private go(x: number, y: number): void {
    this.x = Math.max(0, Math.min(this.columns - 1, x));
    this.y = Math.max(0, Math.min(this.lines - 1, y));
    this.full = false;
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
      if (kind === "(") this.drawing = s[i + 2] === "0";
      return i + 3;
    }
    if (kind === "7") this.kept = { x: this.x, y: this.y, style: this.style };
    else if (kind === "8") this.restore();
    else if (kind === "D") this.down();
    else if (kind === "E") {
      this.x = 0;
      this.down();
    } else if (kind === "M") {
      if (this.y === this.top) this.scroll(-1);
      else this.go(this.x, this.y - 1);
    } else if (kind === "c") this.reset();
    return i + 2;
  }

  /** Said to the terminal itself: a link's address, or a page to open. */
  private told(said: string): void {
    const m = /^(?:8;[^;]*;|(777;open;))(.*)$/s.exec(said);
    if (!m) return;
    const url = /^https?:\/\/[^\s\u0000-\u001f]+$/.test(m[2]!) ? m[2]! : null;
    if (m[1]) this.asked = url ?? this.asked;
    else {
      this.href = url;
      this.wear(this.style);
    }
  }

  private restore(): void {
    this.go(this.kept.x, this.kept.y);
    this.wear(this.kept.style);
  }
  private wear(style: TextStyle): void {
    this.style = style;
    this.st = this.intern(this.href ? { ...style, link: this.href } : style);
  }
  private reset(): void {
    this.href = null;
    this.wear(PLAIN);
    this.main = null;
    this.rows = Array.from({ length: this.lines }, () => this.blank());
    this.top = 0;
    this.bottom = this.lines - 1;
    this.drawing = this.appKeys = this.marksPaste = false;
    this.cursorShown = true;
    this.go(0, 0);
  }

  private csi(body: string, end: string): void {
    const mark = /^[<=>?]/.exec(body)?.[0] ?? "";
    const inner = /[ -/]+$/.exec(body)?.[0] ?? "";
    const nums = body.slice(mark.length, body.length - inner.length).split(/[;:]/).map((v) => (v === "" ? -1 : Math.min(9_999, parseInt(v, 10) || 0)));
    const n = (i = 0, none = 1) => Math.max(nums[i] === undefined || nums[i]! < 0 ? none : nums[i]!, none === 1 ? 1 : 0);
    if (inner === "!" && end === "p") {
      this.wear(PLAIN);
      this.top = 0;
      this.bottom = this.lines - 1;
      this.appKeys = false;
      this.cursorShown = true;
      return;
    }
    if (inner) return;
    if (mark === "?" && (end === "h" || end === "l")) return nums.forEach((v) => this.mode(v, end === "h"));
    if (mark === ">" && end === "c") return void (this.replies += "\u001b[>0;0;0c");
    if (mark) return;
    const row = this.rows[this.y]!;
    switch (end) {
      case "A": return this.go(this.x, Math.max(this.y >= this.top ? this.top : 0, this.y - n()));
      case "B": case "e": return this.go(this.x, Math.min(this.y <= this.bottom ? this.bottom : this.lines - 1, this.y + n()));
      case "C": case "a": return this.go(this.x + n(), this.y);
      case "D": return this.go(this.x - n(), this.y);
      case "E": return this.go(0, this.y + n());
      case "F": return this.go(0, this.y - n());
      case "G": case "`": return this.go(n() - 1, this.y);
      case "H": case "f": return this.go(n(1) - 1, n(0) - 1);
      case "d": return this.go(this.x, n() - 1);
      case "J": {
        const what = n(0, 0);
        if (what === 0) this.erase(this.y, this.x, this.columns);
        if (what === 1) this.erase(this.y, 0, this.x + 1);
        for (let y = 0; y < this.lines; y++) if (what >= 2 || (what === 0 ? y > this.y : y < this.y)) this.erase(y, 0, this.columns);
        if (what === 3) this.past = [];
        return;
      }
      case "K": {
        const what = n(0, 0);
        return this.erase(this.y, what === 0 ? this.x : 0, what === 1 ? this.x + 1 : this.columns);
      }
      case "X": return this.erase(this.y, this.x, Math.min(this.columns, this.x + n()));
      case "P": case "@": {
        const k = Math.min(n(), this.columns - this.x);
        const st = this.erased();
        const blanks = Array<string>(k).fill(" ");
        const plain = Array<number>(k).fill(st);
        if (end === "P") {
          row.ch.splice(this.x, k);
          row.st.splice(this.x, k);
          row.ch.push(...blanks);
          row.st.push(...plain);
        } else {
          row.ch.splice(this.x, 0, ...blanks);
          row.st.splice(this.x, 0, ...plain);
          row.ch.length = row.st.length = this.columns;
        }
        return;
      }
      case "L": case "M":
        if (this.y >= this.top && this.y <= this.bottom) {
          // Lines taken out here are gone, not history.
          const from = this.y;
          for (let i = Math.min(n(), this.bottom - from + 1); i > 0; i--) {
            this.rows.splice(end === "M" ? from : this.bottom, 1);
            this.rows.splice(end === "M" ? this.bottom : from, 0, this.blank());
          }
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
          this.go(0, 0);
        }
        return;
      }
      case "s": return void (this.kept = { x: this.x, y: this.y, style: this.style });
      case "u": return this.restore();
      case "n":
        if (nums[0] === 6) this.replies += `\u001b[${this.y + 1};${this.x + 1}R`;
        if (nums[0] === 5) this.replies += "\u001b[0n";
        return;
      case "c": return void (this.replies += "\u001b[?1;2c");
      case "m": return this.sgr(nums);
    }
  }

  private mode(v: number, on: boolean): void {
    if (v === 1) this.appKeys = on;
    else if (v === 25) this.cursorShown = on;
    else if (v === 2004) this.marksPaste = on;
    else if (v === 47 || v === 1047 || v === 1049) {
      if (on && !this.main) {
        this.main = { rows: this.rows, x: this.x, y: this.y };
        this.rows = Array.from({ length: this.lines }, () => this.blank());
      } else if (!on && this.main) {
        this.rows = this.main.rows;
        const { x, y } = this.main;
        this.main = null;
        this.go(x, y);
        this.appKeys = false;
        this.cursorShown = true;
      }
      this.top = 0;
      this.bottom = this.lines - 1;
    }
  }

  private sgr(nums: number[]): void {
    let s: TextStyle = { ...this.style };
    for (let i = 0; i < nums.length; i++) {
      const v = Math.max(nums[i]!, 0);
      if (v === 0) s = {};
      else if (v === 1) s.bold = true;
      else if (v === 2) s.dim = true;
      else if (v === 3) s.italic = true;
      else if (v === 4) s.underline = true;
      else if (v === 7) s.inverse = true;
      else if (v === 22) { delete s.bold; delete s.dim; }
      else if (v === 23) delete s.italic;
      else if (v === 24) delete s.underline;
      else if (v === 27) delete s.inverse;
      else if (v >= 30 && v <= 37) s.fg = v - 30;
      else if (v >= 90 && v <= 97) s.fg = v - 82;
      else if (v === 39) delete s.fg;
      else if (v >= 40 && v <= 47) s.bg = v - 40;
      else if (v >= 100 && v <= 107) s.bg = v - 92;
      else if (v === 49) delete s.bg;
      else if (v === 38 || v === 48) {
        let c: number | undefined;
        if (nums[i + 1] === 5) {
          c = Math.max(0, Math.min(255, nums[i + 2] ?? 0));
          i += 2;
        } else if (nums[i + 1] === 2) {
          c = 0x1000000 + [2, 3, 4].reduce((all, k) => all * 256 + Math.max(0, Math.min(255, nums[i + k] ?? 0)), 0);
          i += 4;
        } else break;
        if (v === 38) s.fg = c;
        else s.bg = c;
      }
    }
    this.wear(s);
  }

  /** The terminal is another size now (the window, a phone turned): lines are broken anew, and the cursor stays by its letter. */
  resize(columns: number, lines: number): void {
    if (columns === this.columns && lines === this.lines) return;
    const old = this.columns;
    const under = this.main ?? { rows: this.rows, x: this.x, y: this.y };
    const at = under.x + (!this.main && this.full ? 1 : 0);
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
      this.main = { rows, x, y: y - first };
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
        out[out.length - 1]!.text += r.ch[x]!;
      }
      at += this.columns;
    }
    return out;
  }

  /** Every line there is to see, earlier ones first; `caret`: with the cursor drawn, for a program that waits. */
  show(caret = false): ScreenLine[] {
    const drawn = caret && this.cursorShown;
    if (this.main) return linked(this.rows.map((r, y) => this.line([r], drawn && y === this.y ? this.x : -1)), this.columns);
    let last = this.rows.length - 1;
    while (last >= 0 && (!drawn || last !== this.y) && this.rows[last]!.ch.every((c, x) => c === " " && this.rows[last]!.st[x] === 0)) last--;
    const all = [...this.past.slice(-HISTORY), ...this.rows.slice(0, last + 1)];
    const caretRow = all.length - (last + 1) + this.y;
    const out: ScreenLine[] = [];
    for (let i = 0; i < all.length; i++) {
      const from = i;
      while (all[i]!.on && i + 1 < all.length) i++;
      out.push(this.line(all.slice(from, i + 1), drawn && caretRow >= from && caretRow <= i ? (caretRow - from) * this.columns + this.x : -1));
    }
    return linked(out, this.columns);
  }

  /** For a view with less room than a whole-screen program: the row being typed in (-1: none is shown), and the last with anything on it. */
  get places(): { caret: number; last: number } {
    let last = this.rows.length - 1;
    while (last > 0 && this.rows[last]!.ch.every((c, x) => c === " " && this.rows[last]!.st[x] === 0)) last--;
    return { caret: this.cursorShown ? this.y : -1, last };
  }

  /** The same as plain words. */
  text(): string { return this.show().map((l) => l.map((r) => r.text).join("")).join("\n"); }
}

/** A whole output as it reads. `columns` as wide as its terminal was; without one it is never broken. */
export function screenOf(raw: string, columns?: number, lines?: number): Screen {
  // Without a terminal nothing moves the cursor up past what it wrote, and \n alone begins a new line.
  const s = new Screen(columns ?? 400, lines ?? 50);
  s.feed(columns ? raw : raw.replace(/\r?\n/g, "\r\n"), true);
  return s;
}
