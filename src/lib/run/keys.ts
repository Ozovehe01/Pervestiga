// Keys as a terminal has them: what each sends to a program, and what it does to a line written here.

/** What a key press sends to a program in a terminal; null when it is only text (or the browser's own). */
export function keyBytes(k: { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, app = false): string | null {
  if (k.metaKey) return null;
  const arrow = ({ ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D", Home: "H", End: "F" } as Record<string, string>)[k.key];
  const held = 1 + (k.shiftKey ? 1 : 0) + (k.altKey ? 2 : 0) + (k.ctrlKey ? 4 : 0);
  if (arrow) return held > 1 ? `\u001b[1;${held}${arrow}` : `\u001b${app ? "O" : "["}${arrow}`;
  const f = /^F([1-4])$/.exec(k.key)?.[1];
  if (f) return held > 1 ? `\u001b[1;${held}${"PQRS"[Number(f) - 1]}` : `\u001bO${"PQRS"[Number(f) - 1]}`;
  const number = ({ Insert: 2, Delete: 3, PageUp: 5, PageDown: 6, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21, F11: 23, F12: 24 } as Record<string, number>)[k.key];
  if (number) return `\u001b[${number}${held > 1 ? `;${held}` : ""}~`;
  // A line of its own in what is being written, where Enter alone sends it: what programs take for that is Alt and Enter.
  if (k.key === "Enter" && k.shiftKey) return "\u001b\r";
  if (k.key === "Backspace" && k.ctrlKey) return "\u0017";
  const plain = ({ Enter: k.ctrlKey ? "\n" : "\r", Tab: k.shiftKey ? "\u001b[Z" : "\t", Escape: "\u001b", Backspace: "\u007f" } as Record<string, string>)[k.key];
  if (plain) return k.altKey ? `\u001b${plain}` : plain;
  if (k.key.length !== 1) return null;
  if (k.ctrlKey) {
    const c = k.key.toUpperCase().charCodeAt(0);
    return k.key === " " || k.key === "@" ? "\u0000" : c >= 64 && c < 96 ? String.fromCharCode(c & 31) : null;
  }
  return k.altKey ? `\u001b${k.key}` : null;
}

/** What moves and changes a line as bash has it, besides letters: the line then, where the cursor is, and what was cut (Ctrl Y puts it back). */
export function edited(line: string, from: number, to: number, k: { key: string; ctrlKey?: boolean; altKey?: boolean }, kept = ""): { line: string; at: number; cut?: string } | null {
  const [before, after] = [line.slice(0, from), line.slice(to)];
  const left = from - /[\p{L}\p{N}_]*[^\p{L}\p{N}_]*$/u.exec(before)![0].length;
  const right = to + /^[^\p{L}\p{N}_]*[\p{L}\p{N}_]*/u.exec(after)![0].length;
  const name = (k.ctrlKey ? "ctrl " : k.altKey ? "alt " : "") + (k.key.length === 1 ? k.key.toLowerCase() : k.key);
  const go = (at: number) => ({ line, at: Math.max(0, Math.min(line.length, at)) });
  const cut = (a: number, b: number) => ({ line: line.slice(0, a) + line.slice(b), at: a, cut: line.slice(a, b) });
  switch (name) {
    case "ctrl a": case "Home": return go(before.lastIndexOf("\n") + 1);
    case "ctrl e": case "End": return go(to + (after.indexOf("\n") < 0 ? after.length : after.indexOf("\n")));
    case "ctrl b": case "ArrowLeft": return go(from - 1);
    case "ctrl f": case "ArrowRight": return go(to + 1);
    case "alt b": case "alt ArrowLeft": case "ctrl ArrowLeft": return go(left);
    case "alt f": case "alt ArrowRight": case "ctrl ArrowRight": return go(right);
    case "ctrl h": case "Backspace": return from < to ? { line: before + after, at: from } : { line: before.slice(0, -1) + after, at: Math.max(0, from - 1) };
    case "ctrl d": case "Delete": return { line: before + (from < to ? after : after.slice(1)), at: from };
    case "alt d": case "ctrl Delete": return cut(from, right);
    case "alt Backspace": case "ctrl Backspace": return cut(left, to);
    case "ctrl w": return cut(before.replace(/\S+\s*$/, "").length, to);
    case "ctrl u": return cut(0, to);
    case "ctrl k": return cut(from, line.length);
    case "ctrl y": return { line: before + kept + after, at: from + kept.length };
    default: return null;
  }
}
