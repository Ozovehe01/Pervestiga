// Read-only code, highlighted at render time (works in a server component, so
// no editor or runtime JS reaches the browser). It looks like the editor (code-editor.tsx):
// the same colours (src/lib/code/code-theme.ts), font, size and line height, line numbers in a
// quiet gutter, indent guides, and brackets coloured by nesting level (cm-extras.ts). Used by
// shared notes, the examples and Preview.
import { highlightCode, tagHighlighter, type Tag } from "@lezer/highlight";
import type { Parser } from "@lezer/common";
import { parser as python } from "@lezer/python";
import { parser as cpp } from "@lezer/cpp";
import { parser as json } from "@lezer/json";
import { parser as yaml } from "@lezer/yaml";
import { CODE_TOKENS } from "@/lib/code/code-theme";
import { languageConfig } from "@/lib/code/languages";

/** Grammars for static code. A language not listed renders as plain text (still numbered, guided and bracket-coloured). */
const PARSERS: Partial<Record<string, Parser>> = { python, c: cpp, cpp, json, yaml };

const highlighter = tagHighlighter(CODE_TOKENS.map((tok, i) => ({ tag: tok.tag as Tag | Tag[], class: `t${i}` })));

type Span = { text: string; style?: React.CSSProperties };

/** Splits code into styled spans and line breaks. Exported for tests. */
export function highlightSpans(code: string, language: string): Span[] {
  const parser = PARSERS[language];
  if (!parser) return [{ text: code }];
  const out: Span[] = [];
  highlightCode(
    code,
    parser.parse(code),
    highlighter,
    (text, classes) => {
      if (!classes) return void out.push({ text });
      const style: React.CSSProperties = {};
      for (const c of classes.split(" ")) {
        const tok = CODE_TOKENS[Number(c.slice(1))];
        if (tok) Object.assign(style, { color: tok.color, fontStyle: tok.fontStyle, fontWeight: tok.fontWeight });
      }
      out.push({ text, style });
    },
    () => out.push({ text: "\n" }),
  );
  return out;
}

// Bracket colours by depth, as in the editor (cm-extras.ts .cm-bracket-N).
const BRACKETS = ["var(--hl-keyword)", "var(--hl-type)", "var(--hl-number)"];
const STRING_OR_COMMENT = new Set(CODE_TOKENS.filter((t) => t.fontStyle === "italic" || t.color === "var(--hl-string)").map((t) => t.color));

/** The spans cut into lines, with brackets outside strings and comments coloured by nesting level. */
function toLines(spans: Span[]): Span[][] {
  const lines: Span[][] = [[]];
  let depth = 0;
  for (const s of spans) {
    const quoted = s.style?.color !== undefined && STRING_OR_COMMENT.has(s.style.color);
    for (const [i, part] of s.text.split("\n").entries()) {
      if (i > 0) lines.push([]);
      if (!part) continue;
      const line = lines[lines.length - 1]!;
      if (quoted) {
        line.push({ text: part, style: s.style });
        continue;
      }
      let run = "";
      for (const ch of part) {
        const open = "([{".includes(ch);
        if (!open && !")]}".includes(ch)) {
          run += ch;
          continue;
        }
        if (run) {
          line.push({ text: run, style: s.style });
          run = "";
        }
        if (!open) depth = Math.max(0, depth - 1);
        line.push({ text: ch, style: { ...s.style, color: BRACKETS[depth % BRACKETS.length] } });
        if (open) depth++;
      }
      if (run) line.push({ text: run, style: s.style });
    }
  }
  // A final newline doesn't start a line of its own (as the editor and lineCount count them).
  if (lines.length > 1 && lines[lines.length - 1]!.length === 0) lines.pop();
  return lines;
}

/** Indent levels of a line: its leading spaces in the language's indent unit (blank lines take the next line's). */
function indentLevels(lines: string[], unit: number): number[] {
  const raw = lines.map((l) => {
    if (!l.trim()) return -1;
    const lead = (l.match(/^[ \t]*/)?.[0] ?? "").replace(/\t/g, " ".repeat(unit));
    return Math.floor(lead.length / unit);
  });
  for (let i = raw.length - 1, next = 0; i >= 0; i--) {
    if (raw[i] === -1) raw[i] = next;
    else next = raw[i]!;
  }
  return raw;
}

export function StaticCode({ code, language, label, first = 1 }: { code: string; language: string; label: string; /** The number of its first line, for part of a file. */ first?: number }) {
  const lines = toLines(highlightSpans(code, language));
  const text = code.split("\n");
  const unit = Math.max(1, languageConfig(language).indent === "\t" ? 4 : languageConfig(language).indent.length);
  const levels = indentLevels(text.slice(0, lines.length), unit);
  const gutter = `${Math.max(2, String(lines.length + first - 1).length)}ch`;
  return (
    <pre aria-label={label} className="min-h-[72px] overflow-x-auto whitespace-pre py-3 font-mono text-[13.5px] leading-[1.65] text-fg">
      {lines.map((spans, n) => (
        <div key={n} className="flex">
          <span aria-hidden className="shrink-0 select-none pr-3 text-right text-[12px] tabular-nums text-faint" style={{ width: `calc(${gutter} + 0.75rem)` }}>
            {n + first}
          </span>
          <code
            className="min-w-0 pl-1"
            style={
              levels[n]! > 0
                ? {
                    // One hairline per indent level, at each level's column, like the editor's guides.
                    backgroundImage: `repeating-linear-gradient(to right, color-mix(in srgb, var(--fg) 9%, transparent) 0 1px, transparent 1px ${unit}ch)`,
                    backgroundSize: `${levels[n]! * unit}ch 100%`,
                    backgroundRepeat: "no-repeat",
                    backgroundPosition: "0.25rem 0",
                  }
                : undefined
            }
          >
            {spans.length ? spans.map((s, i) => (s.style ? <span key={i} style={s.style}>{s.text}</span> : s.text)) : "\n"}
          </code>
        </div>
      ))}
    </pre>
  );
}
