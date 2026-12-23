// Lines of a Python cell that are the shell's. As in Jupyter they are marked: `!git clone …`, `%pip install x`, or a
// whole %%bash cell. pv_capture.py runs them on the server, where there is a shell, so a cell that has one goes there.
// A command typed as in a terminal isn't run: the cell says so and hands it to the Terminal (terminalCommand).
// Pure; the Android app's ShellLines.kt.

/** Programs a line is known to be meant for when it has no mark in front. */
export const SHELL_NAMES = [
  "pip", "pip3", "python", "python3", "uv", "conda", "mamba", "apt", "apt-get", "sudo", "git", "gh", "ls", "cd", "pwd", "cat", "head", "tail", "mkdir", "rm", "cp", "mv", "touch",
  "wget", "curl", "unzip", "zip", "tar", "gunzip", "node", "npm", "npx", "yarn", "pnpm", "bash", "sh", "chmod", "chown", "find", "grep", "sed", "awk", "echo", "export", "source",
  "which", "make", "cmake", "gcc", "g++", "go", "cargo", "rustc", "java", "javac", "ssh", "scp", "rsync", "df", "du", "ps", "whoami", "uname", "wc", "sort", "uniq", "tree", "ln", "diff",
  "nvidia-smi", "hf", "huggingface-cli", "modal", "vercel", "aws", "wandb", "jupyter", "pytest", "ruff", "black", "ffmpeg", "docker", "kubectl",
] as const;
const NAMES = new Set<string>(SHELL_NAMES);
/** Those a line can be with nothing after: df, say, is more likely a table someone forgot to load. */
const ALONE = new Set(["ls", "pwd", "whoami", "nvidia-smi", "make", "tree", "ps"]);
/** Notebook lines that only the shell can do; the others (%matplotlib, %time …) need none. */
const SHELL_MAGIC = /^%{1,2}(?:pip|conda|mamba|uv|cd|ls|pwd|mkdir|rmdir|rm|cp|mv|cat|run|system|sx|bash|sh|script)\b/;
const WHOLE = /^%%(?:bash|sh|script|writefile|file)\b/;

/** The code with what is in triple-quoted strings blanked, its lines kept. */
const outsideStrings = (code: string) => code.replace(/("""|''')[\s\S]*?(?:\1|$)/g, (s) => s.replace(/[^\n]/g, " ").replace(/^ {3}/, "'' "));

const bound = (name: string, code: string) => /^\w+$/.test(name) && new RegExp(`(?:^|[^\\w.])${name}[ \\t]*(?:=(?!=)|,.*=|:)|\\b(?:import|as|for|def|class)[ \\t]+(?:[^\\n]*[ \\t,(])?${name}\\b`, "m").test(code);

/** The line numbers (from 0) of a cell's marked lines, `needs` being those that only a machine with a shell runs; and of the commands `typed` with no mark. */
export function shellLines(code: string): { all: number[]; needs: number[]; typed: number[]; whole: boolean } {
  const plain = outsideStrings(code);
  const lines = plain.split("\n");
  const first = lines.findIndex((l) => l.trim() && !l.trimStart().startsWith("#"));
  if (first >= 0 && WHOLE.test(lines[first]!)) {
    const all = lines.map((_, i) => i).filter((i) => i >= first);
    return { all, needs: SHELL_MAGIC.test(lines[first]!) ? all : [], typed: [], whole: true };
  }
  // After `from x import *` any name may be the code's own.
  const anyName = /^\s*from\s+\S+\s+import\s+\*/m.test(plain);
  const all: number[] = [];
  const needs: number[] = [];
  const typed: number[] = [];
  // A line that ends in \ goes on in the next, which is what the first is.
  let into: number[][] = [];
  lines.forEach((line, i) => {
    const text = line.trim();
    const goesOn = i > 0 && lines[i - 1]!.endsWith("\\");
    if (!goesOn) {
      const marked = /^(?:!|[A-Za-z_]\w*\s*=\s*!(?!=))/.test(text);
      const name = /^([A-Za-z][\w.+-]*)(?:\s+[^=\s:,)]|$)/.exec(text)?.[1] ?? "";
      const command = !anyName && NAMES.has(name) && (text !== name || ALONE.has(name)) && !/^\s*[\w.+-]+\s+(?:in|is|if|and|or|not)\b/.test(line) && !bound(name, plain);
      into = marked || SHELL_MAGIC.test(text) ? [all, needs] : text.startsWith("%") ? [all] : command ? [typed] : [];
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
  return { commands: typed.map((i) => lines[i]!.trim()).join("\n"), line: typed[0]! + 1, message: `“${shown}” is a terminal command, and a cell runs Python. Run it in the Terminal, or ${here} to run it here.` };
}

/** Whether a cell has a line only a machine with a shell can run. */
export const needsShell = (code: string) => shellLines(code).needs.length > 0;

/** The code as Python for whoever only reads it: its shell and notebook lines as lines that do nothing, each in its place. */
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
      const set = /^([A-Za-z_]\w*)\s*=\s*!/.exec(text!);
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
