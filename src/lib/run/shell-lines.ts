// The lines of a Python cell that are Jupyter's own notation: `!git clone …`, `%pip install x`, `a = !ls`, `print?`, a
// whole %%bash cell, and `ls` or `pip install x` alone in a cell. Jupyter's engine (IPython) reads and runs them on the
// server (pv_capture.py _jupyter), so a cell that has one goes there, and which commands exist is for it to say.
// Among other lines a command with no mark is an error in Jupyter too. It is known by Python's grammar, not by its name:
// two words side by side are never Python. The cell says so and hands it to the Terminal (terminalCommand).
// Pure; the Android app's ShellLines.kt.

/** The words a line of Python can begin with and have another word after (print and exec: Python 2's, whose error Python explains). */
const PYTHON = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case type lazy print exec".split(" "));
/** A name, perhaps options, then what Python can't have there: a word, a string, ~, $ or a path from here. Python's own words between two names (x in y) can. */
const COMMAND = /^([A-Za-z]\w*)[\w.+-]*(?:\s+--?\w[\w-]*)*\s+(?!(?:and|as|async|else|for|if|in|is|not|or)(?![\w./-]))(?:[\w"'~$]|\.(?:[/.]|\s*$))/;
/** Jupyter's notation at the start of a line, in what a name is set to, or a ? for help. */
const MARKED = /^(?:!(?!=)|%{1,2}[A-Za-z]|\?{1,2}[\w%*.]|[A-Za-z_]\w*\s*=\s*(?:!(?!=)|%[A-Za-z]))|^[\w%*.]+\?{1,2}$/;
/** What the browser and the phone have in place already: how figures look, code reloading, a variable. */
const DEVICE = /^%(?:matplotlib|config|load_ext|reload_ext|autoreload|env|set_env)\b/;
/** Whole cells that are Python all the same. */
const PYTHON_CELL = /^%%(?:time|timeit|capture|prun|debug|code_wrap)\b/;
/** All there is in the cell: a name, or a name and what follows it that isn't an assignment or a call. No such line does anything in Python. */
const ALONE = /^[A-Za-z_]\w*(?:\s+(?![=([]|\S{1,3}=)\S.*)?$/;

/** A sum with a name the cell doesn't have (x - 1): a mistake in Python, not a command. */
const SUMS = /^\w+\s+[-+*/%<>&|^@]{1,2}\s+\S/;

/** Strings and comments, whichever begins first: quotes in one don't open another. */
const QUOTED = /("""|''')(?:[^\\]|\\[\s\S])*?(?:\1|$)|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'|#[^\n]*/g;
/** The code with what is in triple-quoted strings blanked, its lines kept. */
const outsideStrings = (code: string) => code.replace(QUOTED, (s, triple?: string) => (triple ? s.replace(/[^\n]/g, " ").replace(/^ {3}/, "'' ") : s));

/** The cell's one line, if that is all it has besides comments and it is a command as Jupyter reads one. */
function aloneLine(code: string): string | null {
  const said = code.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  return said.length === 1 && ALONE.test(said[0]!) && !PYTHON.has(/^\w+/.exec(said[0]!)![0]) ? said[0]! : null;
}

/** The line numbers (from 0) of a cell's lines in Jupyter's notation, `needs` being those that only the server runs; and of the commands `typed` with no mark. */
export function shellLines(code: string): { all: number[]; needs: number[]; typed: number[]; whole: boolean } {
  const plain = outsideStrings(code);
  const lines = plain.split("\n");
  const first = lines.findIndex((l) => l.trim() && !l.trimStart().startsWith("#"));
  if (first >= 0 && lines[first]!.startsWith("%%") && !PYTHON_CELL.test(lines[first]!)) {
    const all = lines.map((_, i) => i).filter((i) => i >= first);
    return { all, needs: all, typed: [], whole: true };
  }
  if (aloneLine(code)) return { all: [first], needs: [first], typed: [], whole: false };
  const all: number[] = [];
  const needs: number[] = [];
  const typed: number[] = [];
  // A line that ends in \ goes on in the next, which is what the first is.
  let into: number[][] = [];
  lines.forEach((line, i) => {
    const text = line.trim();
    const goesOn = i > 0 && lines[i - 1]!.endsWith("\\");
    if (!goesOn) {
      const command = !PYTHON.has(COMMAND.exec(text)?.[1] ?? "print");
      into = DEVICE.test(text) ? [all] : MARKED.test(text) ? [all, needs] : command ? [typed] : [];
    }
    into.forEach((of) => of.push(i));
  });
  return { all, needs, typed, whole: false };
}

/** What a cell has that was meant for a terminal: the commands, the line (from 1) of the first, and what to say about it. */
export function terminalCommand(code: string): { commands: string; line: number; message: string } | null {
  const { typed } = shellLines(code);
  if (!typed.length) return null;
  const lines = code.split("\n");
  const first = lines[typed[0]!]!.trim();
  const shown = first.length > 60 ? `${first.slice(0, 59)}…` : first;
  const here = /^pip3?\s/.test(first) ? "write %pip instead of pip" : "start the line with !";
  return { commands: typed.map((i) => lines[i]!.trim()).join("\n"), line: typed[0]! + 1, message: `“${shown}” isn’t Python. If it’s a command, run it in the Terminal, or ${here} as in Jupyter.` };
}

/**
 * What to hand to the Terminal after a cell failed with `error`: its commands, or the line Python took for sums with
 * a name it doesn't have (`ls -la`, `cd /tmp`, `nvidia-smi`).
 */
export function commandsFor(code: string, error: string): string | null {
  const typed = terminalCommand(code);
  if (typed) return typed.commands;
  const alone = aloneLine(code);
  if (alone && /(?:Syntax|Name|Usage)Error: /.test(error) && !SUMS.test(alone)) return alone;
  const name = /NameError: name '(\w+)' is not defined/.exec(error)?.[1];
  const line = name && outsideStrings(code).split("\n").find((l) => new RegExp(`^${name}(?:[-+]+\\w+)*(?:\\s+[-/~.*][^\\s=].*)?\\s*$`).test(l));
  return line ? line.trim() : null;
}

/** Whether a cell has a line only the server can run. */
export const needsShell = (code: string) => shellLines(code).needs.length > 0;

/** The code as Python for whoever only reads it: its lines in Jupyter's notation as lines that do nothing, each in its place. */
export function withoutMagics(code: string): string {
  const { all, whole } = shellLines(code);
  if (!all.length) return code;
  const at = new Set(all);
  return code
    .split("\n")
    .map((line, i) => {
      if (!at.has(i)) return line;
      if (whole) return `# ${line}`;
      const [, indent, text] = /^(\s*)(.*)$/.exec(line)!;
      const time = /^%time\s+(\S.*)$/.exec(text!);
      const set = /^([A-Za-z_]\w*)\s*=\s*[!%]/.exec(text!);
      return time ? `${indent}${time[1]}` : set ? `${indent}${set[1]} = []  # ${text}` : `${indent}pass  # ${text}`;
    })
    .join("\n");
}

/** The packages a cell's own install lines name (without versions and options), so nothing else installs them too. */
export function installedHere(code: string): string[] {
  const lines = code.split("\n");
  const out: string[] = [];
  for (const i of shellLines(code).needs) {
    const m = /\bpip3?\s+install\s+([^;&|#]+)/.exec(lines[i]!);
    for (const word of m?.[1]?.split(/\s+/) ?? []) {
      const name = /^["']?([A-Za-z0-9][\w.-]*)/.exec(word)?.[1];
      if (name && !out.includes(name)) out.push(name);
    }
  }
  return out;
}
