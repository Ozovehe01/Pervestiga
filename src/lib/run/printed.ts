// What a run printed, laid out to be read: aligned text (a printed DataFrame, a Series, a box or Markdown
// table) as real tables, "loss 0.41  acc 0.9" lines as a table with a column for each name, "name: value"
// as labelled values, ruled lines as headings. It only rearranges what was printed: anything it isn't sure
// of stays as text, and the output as printed is always one tap away. Pure (the Android app mirrors it:
// core Printed.kt, checked against fixtures made from this file).

export type PrintedBlock =
  | { kind: "heading"; text: string }
  /** `index`: how many leading columns name the row. `columns` all blank: no header was printed. */
  | { kind: "table"; columns: string[]; rows: string[][]; index: number; numeric: boolean[] }
  | { kind: "pairs"; rows: [string, string][] }
  /** A labelled piece of writing ("--- ANSWER: …"). */
  | { kind: "passage"; label: string; text: string }
  | { kind: "text"; text: string }
  /** Text whose spacing carries meaning (a tree, code): shown as is. */
  | { kind: "pre"; text: string };

/** Past this many lines the rest is left as text: laying out has to stay instant. */
const MAX_LINES = 4000;
/** A line longer than this (JSON on one line, a long answer) is text, or a passage's when it is ruled. */
const LONG_LINE = 2000;
const NUMBER = /^[-+]?[$€£]?(\d[\d,]*(\.\d*)?|\.\d+)(e[-+]?\d+)?\s?(%|[a-zA-Zµ]{1,3})?$/i;
const WORD_VALUE = /^(nan|inf|-inf|none|true|false|null|na)$/i;

// ------------------------------------------------------------------ small pieces

/** Keeps what a terminal would show of a line redrawn in place (a progress bar), and drops colour codes. */
function terminalLine(line: string): string {
  const plain = line.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r+$/, "");
  return plain.slice(plain.lastIndexOf("\r") + 1).trimEnd();
}

/** np.float64(3.1) → 3.1, and a number with a long tail of digits to six significant ones. */
export function readable(value: string): string {
  return value
    .replace(/\bnp\.(?:float|int|uint)\d*\(([^()]*)\)/g, "$1")
    .replace(/\bnp\.(?:str_|bool_?)\(([^()]*)\)/g, "$1")
    .replace(/(^|[^\w.])(-?\d+\.\d{7,})(?![\w.])/g, (all, before: string, n: string) => {
      const v = Number(n);
      if (!Number.isFinite(v) || Math.abs(v) < 1e-5 || Math.abs(v) >= 1e6) return all;
      const s = v.toPrecision(6);
      return before + (s.includes("e") ? n : s.includes(".") ? s.replace(/\.?0+$/, "") : s);
    });
}

const isNumber = (s: string) => NUMBER.test(s) || WORD_VALUE.test(s);

/** A column of numbers (with their unit, or a ± b) is set to the right. */
function numericColumn(rows: readonly string[][], c: number): boolean {
  let some = false;
  for (const r of rows) {
    const v = (r[c] ?? "").trim();
    if (v === "" || v === "..." || v === "…") continue;
    const parts = v.split(/\s*(?:±|\+\/-|\+-)\s*/);
    if (!parts.every(isNumber)) return false;
    if (parts.some((p) => NUMBER.test(p))) some = true;
  }
  return some;
}

type TableBlock = Extract<PrintedBlock, { kind: "table" }>;

function table(columns: string[], rows: string[][], index: number): TableBlock {
  const shown = rows.map((r) => r.map(readable));
  return { kind: "table", columns, rows: shown, index, numeric: columns.map((_, c) => c >= index && numericColumn(shown, c)) };
}

/** Splits at spaces, keeping what is inside brackets together. */
function tokens(line: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of line) {
    if (depth === 0 && (ch === " " || ch === "\t")) {
      if (cur) out.push(cur);
      cur = "";
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if ((ch === ")" || ch === "]" || ch === "}") && depth > 0) depth--;
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const PM = "\u0001";
/** A line's tokens with "lr=0.1" as two and "0.9 ± 0.1" as one. */
function lineTokens(line: string): string[] {
  const joined = line
    .replace(/(\d)\s+(±|\+\/-|\+-)\s+(\d)/g, `$1${PM}$2${PM}$3`)
    .replace(/(^|[\s,])([A-Za-z_][\w.%/@-]*)\s*=\s*(?=[-+.\d[({'"]|nan|inf|None|True|False)/g, "$1$2 ");
  return tokens(joined).map((t) => t.split(PM).join(" "));
}

const startsLikeValue = (t: string) => /^[-+]?[$€£]?\.?\d/.test(t) || /^[[({]/.test(t) || WORD_VALUE.test(t.replace(/[,;|]+$/, ""));
const trimValue = (t: string) => t.replace(/[,;|:]+$/, "");
const trimLabel = (t: string) => t.replace(/^(?:[|,;:=\-–—>→]+\s*)+/, "").replace(/(?:\s*[|,;:=\-–—>→]+)+$/, "").trim();
/** Units that make "3m" a value; any other word glued to a number ("99.9pct", "95%CI") is a name. */
const UNIT = /^(?=.*\d)[-+]?[$€£]?[\d.,:/-]+(e[-+]?\d+)?(%|s|ms|us|ns|m|h|d|x|k|M|G|B|KB|MB|GB|TB|kB|it\/s)?$/i;

// ------------------------------------------------------------------ dictionaries

/** {'a': 1, 'b': 'x'} as its entries, or null when it isn't one. Nested values stay as printed. */
function dictEntries(text: string): [string, string][] | null {
  if (!text.startsWith("{") || !text.endsWith("}")) return null;
  const inner = text.slice(1, -1).trim();
  if (!inner) return null;
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (quote) {
      if (ch === "\\") cur += ch + (inner[++i] ?? "");
      else {
        cur += ch;
        if (ch === quote) quote = "";
      }
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    if (depth < 0) return null;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (quote || depth !== 0) return null;
  if (cur.trim()) parts.push(cur);
  const unquote = (s: string) => (s.length > 1 && (s[0] === "'" || s[0] === '"') && s.endsWith(s[0]) ? s.slice(1, -1) : s);
  const out: [string, string][] = [];
  for (const p of parts) {
    const m = /^\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\([^()]*\)|[^:'"]+?)\s*:\s*(.+?)\s*$/.exec(p);
    if (!m) return null;
    out.push([unquote(m[1]!), unquote(m[2]!)]);
  }
  return out;
}

/** "counts: {…}" as its name and entries. */
function namedDict(line: string): { name: string; entries: [string, string][] } | null {
  const at = line.indexOf("{");
  if (at < 0) return null;
  const entries = dictEntries(line.slice(at).trim());
  if (!entries) return null;
  const name = line.slice(0, at).trim();
  if (name.includes("{") || name.length > 80) return null;
  return { name: trimLabel(name), entries };
}

// ------------------------------------------------------------------ tables

type Took = { blocks: PrintedBlock[]; next: number; more?: boolean };

/** Lines a reader has looked at and turned down as a group: it skips the rest of them (long outputs stay quick). */
type TurnedDown = Map<string, number>;

const blankAt = (s: string, i: number) => i >= s.length || s[i] === " ";

/**
 * A table printed in columns that end at the same place (pandas' to_string, R's data frames). Its columns
 * end where a header word ends and every row has a value ending there too.
 */
function alignedTable(lines: readonly string[], i: number, printed: string, down: TurnedDown): Took | null {
  if (i < (down.get("aligned") ?? 0)) return null;
  let header = printed;
  const more = header.endsWith("\\");
  if (more) header = header.slice(0, -1).trimEnd();
  const width = header.length;
  const names = [...header.matchAll(/\S+/g)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
  if (!names.length || !/^\s|\s{2,}/.test(header)) return null;
  // Numbers there are the first row of something else, unless the header is set in from the row names.
  if (!header.startsWith("  ") && (names.some((n) => n.text === "|" || /\d\.\d/.test(n.text)) || names.slice(1).every((n) => NUMBER.test(n.text)))) return null;
  // The name of the index sits on its own line under the header.
  let at = i + 1;
  let indexName = "";
  const second = lines[at];
  const alone = second ? /^(\S+(?: \S+)*)(?:\s+\.\.\.)?$/.exec(second) : null;
  if (alone && header.startsWith(" ") && alone[1]!.length < names[0]!.start && lines[at + 1]?.length === width) {
    indexName = alone[1]!;
    at++;
  }
  const fits = (row: string, end: number, from: number) => blankAt(row, end) && (!blankAt(row, end - 1) || row.slice(from, end).trim() === "");
  const body: string[] = [];
  for (let j = at; j < lines.length && lines[j]!.length === width && body.length < 3; j++) body.push(lines[j]!);
  if (!body.length) return null;
  const cols: { name: string; start: number; end: number }[] = [];
  let axis = "";
  let held: { text: string; start: number } | null = null;
  for (let k = 0; k < names.length; k++) {
    const n = names[k]!;
    const start: number = held?.start ?? n.start;
    const text: string = held ? `${held.text} ${n.text}` : n.text;
    const from: number = cols.at(-1)?.end ?? 0;
    if (body.every((r) => fits(r, n.end, from))) {
      cols.push({ name: text, start, end: n.end });
      held = null;
    } else if (names[k + 1] && names[k + 1]!.start === n.end + 1) held = { text, start };
    else if (k === 0 && n.start === 0) axis = n.text;
    else return null;
  }
  if (held || !cols.length) return null;
  const rows: string[] = [];
  let next = at;
  for (; next < lines.length; next++) {
    const row = lines[next]!;
    if (row.length !== width || !cols.every((c, k) => fits(row, c.end, cols[k - 1]?.end ?? 0))) break;
    rows.push(row);
  }
  if (!rows.length) return null;
  // The row names stand at the line's start, before the first gap that runs down every line (a wide one
  // first: a single space may only be a space every name happens to have).
  const all = [header, ...rows];
  const gaps: [number, number][] = [];
  for (let c = 0; c < cols[0]!.end; c++) {
    if (!all.every((r) => blankAt(r, c))) continue;
    const open = gaps.at(-1);
    if (open && open[1] === c) open[1] = c + 1;
    else gaps.push([c, c + 1]);
  }
  const gap = gaps[0]?.[0] === 0 ? undefined : (gaps.find(([from, to]) => to - from >= 2) ?? gaps[0]);
  const limit = gap?.[1] ?? 0;
  const named = rows.map((r) => r.slice(0, limit));
  const hasIndex = limit > 0 && named.some((t) => t.trim()) && named.every((t) => !t.trim() || t[0] !== " ");
  if (cols.length < 2 && !(hasIndex && header.startsWith("  "))) {
    down.set("aligned", next);
    return null;
  }
  const cells = rows.map((r) => {
    const out = cols.map((c, k) => r.slice(k ? cols[k - 1]!.end : hasIndex ? limit : 0, c.end).trim());
    return hasIndex ? [r.slice(0, limit).trim().replace(/\s{2,}/g, " · "), ...out] : out;
  });
  const columns = [...(hasIndex ? [indexName || axis] : []), ...cols.map((c) => c.name)];
  // "[9 rows x 8 columns]" says what the table already shows.
  let after = next;
  if (lines[after] === "" && /^\[\d+ rows x \d+ columns\]$/.test(lines[after + 1] ?? "")) after += 2;
  const made = table(columns, cells, hasIndex ? 1 : 0);
  return { blocks: [more || down.get("wide") ? made : withoutCount(made)], next: after, more };
}

/** Rows only counted from 0 have no names worth a column. */
function withoutCount(t: TableBlock): TableBlock {
  if (t.index !== 1 || t.columns[0] || !t.rows.every((r, n) => r[0] === String(n))) return t;
  return { ...t, columns: t.columns.slice(1), rows: t.rows.map((r) => r.slice(1)), index: 0, numeric: t.numeric.slice(1) };
}

/** The same, and a title printed on the header's own line: print("Scores:", df). */
function titledTable(lines: readonly string[], i: number, down: TurnedDown): (Took & { title: string }) | null {
  const line = lines[i]!;
  const plain = alignedTable(lines, i, line, down);
  if (plain) return { ...plain, title: "" };
  for (const at of [i + 1, i + 2]) {
    const extra = line.length - (lines[at]?.length ?? line.length);
    if (extra <= 0 || line[extra - 1] !== " ") continue;
    const got = alignedTable(lines, i, line.slice(extra), down);
    if (got) return { ...got, title: line.slice(0, extra).trim() };
  }
  return null;
}

const DTYPE = /^(?:(?:Freq|Name|Length): .*, )?dtype: \S.*$/;

/** A printed Series: a name and a value on each line, the values ending at the same place. */
function series(lines: readonly string[], i: number, down: TurnedDown): { rows: string[][]; name: string | null; next: number } | null {
  if (i < (down.get("series") ?? 0)) return null;
  const rows: string[][] = [];
  let width = -1;
  let next = i;
  for (; next < lines.length; next++) {
    let line = lines[next]!;
    if (width < 0 && line.startsWith(" ") && lines[next + 1]?.length === line.length - 1) line = line.slice(1);
    const m = /^(\S.*?)\s{2,}(\S+)$/.exec(line);
    if (/^\s+\.{2,3}$/.test(line) && rows.length) {
      rows.push(["…", "…"]);
      continue;
    }
    if (!m || (width >= 0 && line.length !== width) || /\s{2,}/.test(m[1]!)) break;
    width = line.length;
    rows.push([m[1]!, m[2]!]);
  }
  if (!rows.length) return null;
  const tail = lines[next] ?? "";
  if (DTYPE.test(tail)) return { rows, name: /(?:^|, )Name: (.*?), /.exec(tail)?.[1] ?? null, next: next + 1 };
  if (rows.length >= 3 && rows.every((r) => isNumber(r[1]!))) return { rows, name: null, next };
  down.set("series", next);
  return null;
}

/** Tables drawn with lines: polars and DuckDB boxes, tabulate's grids, Markdown. */
function drawnTable(lines: readonly string[], i: number, down: TurnedDown): Took | null {
  if (i < (down.get("drawn") ?? 0) || !/^\s*[│┌╭╔|+]/.test(lines[i]!)) return null;
  const rows: string[][] = [];
  let ruled = false;
  let next = i;
  for (; next < lines.length; next++) {
    const l = lines[next]!.trim();
    if (/^[┌╭╔├╞╠└╰╚+|][─═╌┄┬┼┴╪╫╤╧┐┤╡┘╮╯╔╗╝╣╦╩╬┆+\-=:|\s]*$/.test(l) && /[─═\-=]/.test(l)) {
      ruled = true;
      continue;
    }
    if (!/^[│|].*[│|]$/.test(l)) break;
    const cells = l.slice(1, -1).split(/[│┆|]/).map((c) => c.trim());
    // polars prints each column's type under its name.
    if (rows.length && cells.every((c) => /^-{3}$/.test(c))) {
      next++;
      continue;
    }
    rows.push(cells);
  }
  const n = rows[0]?.length ?? 0;
  if (!ruled || rows.length < 2 || n < 1 || rows.some((r) => r.length !== n)) {
    down.set("drawn", next);
    return null;
  }
  return { blocks: [table(rows[0]!, rows.slice(1), 0)], next };
}

/** A printed array of rows: [[1 2] [3 4]]. */
function matrix(lines: readonly string[], i: number): Took | null {
  if (!/^\s*\[\[/.test(lines[i]!)) return null;
  const rows: string[][] = [];
  for (let j = i; j < lines.length && j < i + 60; j++) {
    const m = /^\s*(\[{1,2})([^[\]]*)(\]{1,2})$/.exec(lines[j]!);
    if (!m || (j > i && m[1]!.length === 2)) return null;
    rows.push(m[2]!.trim().split(/[\s,]+/).filter(Boolean));
    if (m[3]!.length === 2) {
      const n = rows[0]!.length;
      if (!n || rows.length < 2 || rows.some((r) => r.length !== n || !r.every((v) => isNumber(v)))) return null;
      return { blocks: [table(rows[0]!.map(() => ""), rows, 0)], next: j + 1 };
    }
  }
  return null;
}

/** Where a line's own name ends: nowhere, at its first ": ", or at its first wide gap. */
const NAMED: readonly ((line: string) => [string, string] | null)[] = [
  (l) => ["", l],
  (l) => {
    const at = l.indexOf(": ");
    return at > 0 && at <= 70 ? [l.slice(0, at).replace(/\s{2,}/g, " ").trim(), l.slice(at + 2)] : null;
  },
  (l) => {
    const m = /^(\S.*?)\s{2,}(\S.*)$/.exec(l);
    return m ? [m[1]!, m[2]!] : null;
  },
];

/** Lines that say the same things with different values ("step 25 loss 1.94"), as one table. */
function repeatedLines(lines: readonly string[], i: number, down: TurnedDown): Took | null {
  let best: Took | null = null;
  NAMED.forEach((split, k) => {
    if (i < (down.get(`named${k}`) ?? 0)) return;
    const got = repeated(lines, i, split);
    if (typeof got === "number") down.set(`named${k}`, got);
    else if (got && (!best || got.next > best.next)) best = got;
  });
  return best;
}

/** Null: not such lines. A number: such lines up to there, which make no table. */
function repeated(lines: readonly string[], i: number, split: (line: string) => [string, string] | null): Took | number | null {
  const head = split(lines[i]!);
  if (!head) return null;
  const model = lineTokens(head[1]);
  if (model.length < 2 || model.length > 40) return null;
  const rows = [{ name: head[0], toks: model }];
  const seen = model.map((t) => new Set([t]));
  for (let j = i + 1; j < lines.length; j++) {
    const s = lines[j] ? split(lines[j]!) : null;
    if (!s || (s[0] === "") !== (head[0] === "")) break;
    const toks = lineTokens(s[1]);
    if (toks.length !== model.length) break;
    let differ = 0;
    const alike = toks.every((t, k) => {
      if (seen[k]!.has(t)) return true;
      if (startsLikeValue(t) && startsLikeValue(model[k]!)) return true;
      if (k > 0 && (startsLikeValue(model[k - 1]!) || model[k - 1] !== toks[k - 1])) return false;
      return ++differ <= 2;
    });
    if (!alike) break;
    toks.forEach((t, k) => seen[k]!.add(t));
    rows.push({ name: s[0], toks });
  }
  if (rows.length < 2) return null;
  const columns: string[] = [];
  const cells: string[][] = rows.map(() => []);
  let label: string[] = [];
  let labelled = 0;
  for (let k = 0; k < model.length; k++) {
    const same = rows.every((r) => r.toks[k] === model[k]);
    const word = same && (!startsLikeValue(model[k]!) || (/[A-Za-z]/.test(model[k]!) && !UNIT.test(trimValue(model[k]!)) && !/^[[({]/.test(model[k]!)));
    if (word) {
      label.push(model[k]!);
      continue;
    }
    const name = trimLabel(label.join(" "));
    if (name.split(" ").length > 6) return i + rows.length;
    label = [];
    // A dictionary in the line gives a column for each of its names.
    const dicts = rows.map((r) => dictEntries(trimValue(r.toks[k]!)));
    const keys = dicts[0]?.map((e) => e[0]);
    if (keys && dicts.every((d) => d && d.length === keys.length && d.every((e, n) => e[0] === keys[n]))) {
      keys.forEach((key, n) => {
        columns.push(name ? `${name} ${key}` : key);
        dicts.forEach((d, r) => cells[r]!.push(d![n]![1]));
      });
      labelled += keys.length;
      continue;
    }
    if (name) labelled++;
    columns.push(name);
    rows.forEach((r, n) => cells[n]!.push(trimValue(r.toks[k]!)));
  }
  if (!columns.length) return i + rows.length;
  const tail = label.join(" ");
  if (tail) cells.forEach((c) => (c[c.length - 1] += ` ${tail}`));
  const named = head[0] !== "";
  if (named) {
    columns.unshift("");
    cells.forEach((c, n) => c.unshift(rows[n]!.name));
  }
  const values = columns.slice(named ? 1 : 0);
  const numeric = values.some((_, c) => cells.every((r) => /^(\[|[-+]?[$€£]?\.?\d)/.test(r[c + (named ? 1 : 0)]!) || WORD_VALUE.test(r[c + (named ? 1 : 0)]!)));
  const allNumbers = !named && columns.length > 1 && cells.every((r) => r.every((v) => isNumber(v)));
  if (!numeric || !(labelled >= 2 || (labelled === 1 && rows.length >= 3) || (allNumbers && rows.length >= 3))) return i + rows.length;
  const nameFirst = named || (columns[0] === "" && !allNumbers);
  return { blocks: [table(columns, cells, nameFirst ? 1 : 0)], next: i + rows.length };
}

/** Lines each holding a dictionary: one table when they share their names, else a small table for each. */
function dictLines(lines: readonly string[], i: number): Took | null {
  const got: { name: string; entries: [string, string][] }[] = [];
  let next = i;
  for (; next < lines.length; next++) {
    const d = lines[next] ? namedDict(lines[next]!) : null;
    if (!d) break;
    const keys = got[0]?.entries.map((e) => e[0]).join("\n");
    if (keys !== undefined && keys !== d.entries.map((e) => e[0]).join("\n")) break;
    got.push(d);
  }
  if (!got.length) return null;
  if (got.length === 1) {
    const { name, entries } = got[0]!;
    const head: PrintedBlock[] = name ? [{ kind: "heading", text: name }] : [];
    return { blocks: [...head, table(["", ""], entries.map((e) => [...e]), 1)], next };
  }
  return { blocks: [table(["", ...got[0]!.entries.map((e) => e[0])], got.map((g) => [g.name, ...g.entries.map((e) => e[1])]), 1)], next };
}

// ------------------------------------------------------------------ labelled values

/** Words that tie a sentence together rather than name a value ("folds 24 covering 2023 to 2025"). */
const LINKING = /^(to|of|in|at|on|by|for|from|and|or|with|is|are|was|the|a|an)$/i;

/** "loss 1.56 ppl 4.78" as its names and values: every word belongs to a value that follows it. */
function valueRun(line: string): [string, string][] | null {
  const out: [string, string][] = [];
  let label: string[] = [];
  for (const raw of lineTokens(line)) {
    const t = trimValue(raw);
    if (t.startsWith("(") && out.length && !label.length) {
      out[out.length - 1]![1] += ` ${t}`;
      continue;
    }
    const plain = /^[[(]/.test(t) ? /^[[(][-+\d.,\s:eE]+[\])]$/.test(t) : t.split(/ (?:±|\+\/-|\+-) /).every((p) => UNIT.test(p) || WORD_VALUE.test(p));
    if (!plain) {
      label.push(raw);
      continue;
    }
    if (label.length === 1 && /^(->|→)$/.test(label[0]!) && out.length) {
      out[out.length - 1]![1] += ` → ${t}`;
      label = [];
      continue;
    }
    const name = trimLabel(label.join(" "));
    if (!name || !/[A-Za-z]/.test(name) || LINKING.test(name)) return null;
    out.push([name, t]);
    label = [];
  }
  if (label.length || !out.length) return null;
  const longest = Math.max(...out.map((p) => p[0].split(" ").length));
  return longest <= (out.length > 1 ? 6 : 3) ? out : null;
}

function colonPair(line: string): [string, string] | null {
  const m = /^([^:{}[\]"]{1,60}):\s+(\S.*)$/.exec(line);
  if (!m) return null;
  const name = m[1]!.trim();
  if (name.split(/\s+/).length > 9 || /\d{4,}/.test(name) || !/^[A-Za-z]/.test(name)) return null;
  if (name.split("(").length !== name.split(")").length) return null;
  return [name, m[2]!];
}

/** "name: value" where the value holds more of them: "days: 62 weeks 12" is two, "error: day 3.8 night 8.1" one with parts. */
function spread([name, value]: [string, string]): [string, string][] {
  const dict = /^(\{[^{}]*\})\s*(.*)$/.exec(value);
  const entries = dict ? dictEntries(dict[1]!) : null;
  if (entries) return [[name, entries.map((e) => e.join(" ")).join(" · ")], ...(dict![2] ? (valueRun(dict![2]) ?? [["", dict![2]] as [string, string]]) : [])];
  const parts = valueRun(value);
  if (parts && parts.length > 1) return [[name, parts.map((p) => p.join(" ")).join(" · ")]];
  const [first, ...rest] = lineTokens(value);
  const more = rest.length && first && UNIT.test(trimValue(first)) ? valueRun(rest.join(" ")) : null;
  return more ? [[name, trimValue(first!)], ...more] : [[name, value]];
}

function pairsOf(line: string): [string, string][] | null {
  const s = line.trim();
  if (/\s\|\|?\s/.test(s)) {
    const parts = s.split(/\s+\|\|?\s+/).map((p) => pairsOf(p));
    return parts.every((p) => p) ? parts.flatMap((p) => p!) : null;
  }
  const colons = s.split(": ").length - 1;
  const colon = colonPair(s);
  if (colons === 1 && colon) return spread(colon);
  return valueRun(s) ?? (colon ? spread(colon) : null);
}

// ------------------------------------------------------------------ headings and passages

/** "=== Title", "##### Title", "--- NAME: text": its words ("" for a bare rule) and its mark. Null: not one. */
function ruled(line: string): { text: string; mark: string } | null {
  if (line.length > LONG_LINE) {
    const long = /^\s?(={3,20}|#{2,20}|-{3,20}|\*{3,20})\s+(\S.*)$/.exec(line);
    return long ? { text: long[2]!.trim(), mark: long[1]! } : null;
  }
  const m = /^\s?(={3,}|#{2,}|-{3,}|\*{3,}|_{3,}|~{3,}|─{3,}|═{3,})(?:\s+(\S.*?))?\s*(?:={3,}|#{3,}|-{3,}|\*{3,}|_{3,}|~{3,}|─{3,}|═{3,})?$/.exec(line);
  return m ? { text: (m[2] ?? "").trim(), mark: m[1]! } : null;
}

// ------------------------------------------------------------------ all of it

/** Words that name what follows; a line of values ("(48842, 16)", "AUC gap 0.02") is not a title. */
const titleLike = (s: string) => s.length <= 90 && /^[A-Za-z]/.test(s) && !/^(Saved|Loaded|Loading|Downloaded|Downloading|Wrote|Written|Done|Finished|Using)\b/i.test(s) && !/\s{2,}\S|\d\.\d|\s\d+\s+\d+$|[.!?]$/.test(s);

/** Lays out what a run printed. Every word printed is in the blocks, apart from rules and type lines. */
export function layoutPrinted(stdout: string): PrintedBlock[] {
  const all = stdout.replace(/\n+$/, "").split("\n").map(terminalLine);
  const lines = all.slice(0, MAX_LINES).map((l) => l.replace(/^\[1\]\s+(?=\S)/, "").replace(/\t/g, "    "));
  const out: PrintedBlock[] = [];
  let text: string[] = [];
  let pairs: [string, string][] = [];
  let lastPair = "";
  let lastCount = 0;
  const down: TurnedDown = new Map();
  const marks = new Set<string>();
  const parts = (mark: string | undefined) => mark !== undefined && (marks.has(mark) || !/^#{2,4}$/.test(mark));
  const flushText = () => {
    if (!text.length) return;
    const body = text.join("\n");
    const shaped = text.some((l) => /^\s{2,}\S|\S\s{3,}\S|[├└│┌]/.test(l));
    out.push(shaped ? { kind: "pre", text: body } : { kind: "text", text: readable(body) });
    text = [];
  };
  const flushPairs = () => {
    if (pairs.length) out.push({ kind: "pairs", rows: pairs.map(([k, v]) => [k, readable(v)]) });
    pairs = [];
    lastPair = "";
  };
  const flush = () => {
    flushText();
    flushPairs();
  };
  /** A short line right above a table is its title. */
  const titled = () => {
    // "HELD-OUT 19-24" reads as a name and a value until a table follows it.
    if (!text.length && pairs.length && /^([A-Z]|all\b)|\d-\d/.test(lastPair) && titleLike(lastPair)) {
      const title = lastPair;
      pairs.length -= lastCount;
      flushPairs();
      text.push(title);
    }
    const last = text.at(-1);
    if (last === undefined || !titleLike(last.trim())) return flush();
    text.pop();
    flush();
    out.push({ kind: "heading", text: last.trim().replace(/:$/, "") });
  };
  let i = 0;
  let wide = false;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    if (line.length > LONG_LINE && !ruled(line)) {
      flushPairs();
      text.push(line);
      i++;
      continue;
    }
    const drawn = drawnTable(lines, i, down) ?? matrix(lines, i);
    const aligned = drawn ? null : titledTable(lines, i, down);
    const tableHere = drawn ?? aligned;
    if (tableHere) {
      // pandas prints a table too wide for the page in parts, with a "\" where it goes on.
      const before = out.at(-1);
      const part = tableHere.blocks[0]!;
      if (wide && !text.length && !pairs.length && before?.kind === "table" && part.kind === "table" && part.index === before.index && part.rows.length === before.rows.length && part.rows.every((r, n) => r[0] === before.rows[n]![0])) {
        const whole = table([...before.columns, ...part.columns.slice(part.index)], before.rows.map((r, n) => [...r, ...part.rows[n]!.slice(part.index)]), before.index);
        out[out.length - 1] = tableHere.more ? whole : withoutCount(whole);
      } else {
        if (aligned?.title) {
          flush();
          out.push({ kind: "heading", text: aligned.title.replace(/:$/, "") });
        } else {
          // df.shape right above df: say which number is which.
          const shape = /^\((\d+), (\d+)\)$/.exec(text.at(-1)?.trim() ?? "");
          if (shape && part.kind === "table" && Number(shape[2]) === part.columns.length - part.index) {
            text.pop();
            flushText();
            pairs.push(["Size", `${shape[1]} rows × ${shape[2]} columns`]);
            lastPair = "";
          }
          titled();
        }
        out.push(...tableHere.blocks);
      }
      wide = Boolean(tableHere.more);
      down.set("wide", wide ? 1 : 0);
      i = tableHere.next;
      continue;
    }
    const list = series(lines, i, down);
    if (list) {
      let first = "";
      if (list.name !== null && text.length && /^\s?[A-Za-z_]\S*(?: \S+){0,2}$/.test(text.at(-1)!) && titleLike(text.at(-1)!.trim()) && !text.at(-1)!.endsWith(":")) first = text.pop()!.trim();
      titled();
      out.push(table([first, list.name ?? ""], list.rows, 1));
      i = list.next;
      continue;
    }
    const found = ruled(line);
    if (found) {
      const rule = found.text;
      marks.add(found.mark);
      flush();
      i++;
      if (!rule) continue;
      const dict = namedDict(rule);
      const label = /^([^:]{1,40}):(?:\s+(.*))?$/.exec(rule);
      if (dict) {
        if (dict.name) out.push({ kind: "heading", text: dict.name });
        out.push(table(["", ""], dict.entries.map((e) => [...e]), 1));
      } else if (label) {
        // Its text runs to the next ruled line (a Markdown "### Heading" is the text's own, unless the
        // output rules its parts that way); the last one ends at a blank line.
        let end = i;
        while (end < lines.length && !parts(ruled(lines[end]!)?.mark)) end++;
        if (end >= lines.length) {
          end = i;
          while (end < lines.length && lines[end]!.trim()) end++;
        }
        const body = [label[2] ?? "", ...lines.slice(i, end)].join("\n").trim();
        out.push(body ? { kind: "passage", label: label[1]!, text: body } : { kind: "heading", text: label[1]! });
        i = end;
      } else out.push({ kind: "heading", text: rule });
      continue;
    }
    const took = repeatedLines(lines, i, down) ?? dictLines(lines, i);
    if (took) {
      const named = took.blocks[0]!;
      if (named.kind === "heading") {
        const values = titleLike(named.text) ? null : (took.blocks.shift(), pairsOf(named.text));
        if (values) {
          flushText();
          pairs.push(...values);
        } else if (took.blocks.length === 1) text.push(named.text);
        flush();
      } else titled();
      out.push(...took.blocks);
      i = took.next;
      continue;
    }
    if (/^\s?[^\s].{0,88}:$/.test(line) && !/[{}();]/.test(line.slice(-3, -1))) {
      flush();
      out.push({ kind: "heading", text: line.trim().slice(0, -1) });
      i++;
      continue;
    }
    const inset = /^ */.exec(line)![0].length;
    const pair = inset < 2 || (inset < 4 && pairs.length) ? pairsOf(line) : null;
    if (pair) {
      flushText();
      pairs.push(...pair);
      lastPair = line.includes(": ") ? "" : line.trim();
      lastCount = pair.length;
      i++;
      continue;
    }
    // An answer that runs over several lines stays with its name ("A: 1. … / 2. …").
    const last = pairs.at(-1);
    if (last && !text.length && last[1].split(" ").length >= 8 && !/^\s{2,}/.test(line)) last[1] += `\n${line.trim()}`;
    else {
      flushPairs();
      text.push(line);
    }
    i++;
  }
  flush();
  if (all.length > MAX_LINES) out.push({ kind: "pre", text: all.slice(MAX_LINES).join("\n") });
  return out;
}

/** True when laying it out changes how it reads (else plain text shows, and there is nothing to switch). */
export const laidOut = (blocks: readonly PrintedBlock[]): boolean => blocks.some((b) => b.kind !== "text" && b.kind !== "pre");

// ------------------------------------------------------------------ messages (stderr)

export type Messages = {
  /** What Pervestiga itself says about the run (a time limit, the GPU used): always shown. */
  ours: string[];
  /** The rest (library warnings, progress bars), each once, with how often it came. */
  others: { text: string; times: number }[];
  lines: number;
};

/** Sorts what a run wrote to stderr: our own lines, then every other message once. */
export function sortMessages(stderr: string): Messages {
  const ours: string[] = [];
  const seen = new Map<string, { text: string; times: number }>();
  let lines = 0;
  let last: { text: string; times: number } | null = null;
  for (const raw of stderr.split("\n")) {
    const line = terminalLine(raw);
    if (!line.trim()) {
      last = null;
      continue;
    }
    const own = /^\[Pervestiga\]\s+(.*)$/.exec(line);
    if (own) {
      ours.push(own[1]!);
      last = null;
      continue;
    }
    lines++;
    // The code line a warning quotes under itself belongs to it.
    if (last && /^\s+\S/.test(line)) {
      if (last.times === 1 && !last.text.includes(`\n${line}`)) last.text += `\n${line}`;
      continue;
    }
    // A progress bar redraws itself: its last state stands for all of them.
    const bar = /^(.*?)\s*\d{1,3}%\|/.exec(line);
    const key = bar ? `bar:${bar[1]}` : line;
    const had = seen.get(key);
    if (had) {
      had.times++;
      if (bar) had.text = line.trimStart();
      last = had;
    } else {
      last = { text: line.trimStart(), times: 1 };
      seen.set(key, last);
    }
  }
  return { ours, others: [...seen.values()], lines };
}
