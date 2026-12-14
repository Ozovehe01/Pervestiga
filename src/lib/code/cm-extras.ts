"use client";
// Editor pieces the best editors have, for every language:
//   - rainbow brackets: each nesting level its own colour, so a long call reads at a glance;
//   - inline diagnostics: the first problem on a line written faintly at its end (no hovering);
//   - one-click fixes on lint problems that have one (the lint tooltip's "Fix");
//   - the find / replace panel (Mod-F) styled like the app;
//   - Alt+click adds a cursor (as in VS Code), leaving Mod+click for go to definition.
import { forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";

// ------------------------------------------------------------------ rainbow brackets

const LEVELS = 3;
const bracketMarks = Array.from({ length: LEVELS }, (_, i) => Decoration.mark({ class: `cm-bracket-${i}` }));
const OPEN = "([{";
const CLOSE = ")]}";

function rainbow(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const tree = syntaxTree(view.state);
  for (const { from, to } of view.visibleRanges) {
    // Depth at the start of the visible range: brackets still open before it.
    let depth = 0;
    const before = view.state.sliceDoc(Math.max(0, from - 4000), from);
    for (const ch of before) {
      if (OPEN.includes(ch)) depth++;
      else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    }
    const text = view.state.sliceDoc(from, to);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      const isOpen = OPEN.includes(ch);
      if (!isOpen && !CLOSE.includes(ch)) continue;
      const pos = from + i;
      const node = tree.resolveInner(pos, 1).name;
      if (/String|Comment|Regexp/.test(node)) continue;
      if (!isOpen) depth = Math.max(0, depth - 1);
      b.add(pos, pos + 1, bracketMarks[depth % LEVELS]!);
      if (isOpen) depth++;
    }
  }
  return b.finish();
}

const rainbowBrackets = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = rainbow(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = rainbow(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

// ------------------------------------------------------------------ inline diagnostics

class LineMessage extends WidgetType {
  constructor(
    readonly text: string,
    readonly severity: Diagnostic["severity"],
  ) {
    super();
  }
  eq(other: LineMessage) {
    return other.text === this.text && other.severity === this.severity;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = `cm-inlineDiag cm-inlineDiag-${this.severity}`;
    span.textContent = this.text;
    span.setAttribute("aria-hidden", "true"); // the lint tooltip and panel read it out
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

function lineMessages(view: EditorView): DecorationSet {
  const firsts = new Map<number, Diagnostic>();
  forEachDiagnostic(view.state, (d, from) => {
    const line = view.state.doc.lineAt(from).number;
    const had = firsts.get(line);
    if (!had || (had.severity !== "error" && d.severity === "error")) firsts.set(line, d);
  });
  const b = new RangeSetBuilder<Decoration>();
  for (const [n, d] of [...firsts.entries()].sort((a, b) => a[0] - b[0])) {
    const line = view.state.doc.line(n);
    const text = d.message.replace(/\s+/g, " ").slice(0, 90);
    b.add(line.to, line.to, Decoration.widget({ widget: new LineMessage(text, d.severity), side: 1 }));
  }
  return b.finish();
}

const inlineDiagnostics = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = lineMessages(view);
    }
    update(u: ViewUpdate) {
      // Diagnostics arrive in their own transactions; recomputing per update is cheap for a cell.
      if (u.docChanged || u.transactions.length) this.decorations = lineMessages(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

// ------------------------------------------------------------------ theme

const extrasTheme = EditorView.theme({
  ".cm-bracket-0": { color: "var(--hl-keyword)" },
  ".cm-bracket-1": { color: "var(--hl-type)" },
  ".cm-bracket-2": { color: "var(--hl-number)" },
  ".cm-inlineDiag": { marginLeft: "2.5ch", fontSize: "12px", fontStyle: "italic", opacity: "0.75", fontFamily: "var(--font-sans, inherit)", pointerEvents: "none" },
  ".cm-inlineDiag-error": { color: "var(--danger, #c0392b)" },
  ".cm-inlineDiag-warning": { color: "var(--muted)" },
  ".cm-inlineDiag-info, .cm-inlineDiag-hint": { color: "var(--faint)" },
  ".cm-diagnosticAction": { backgroundColor: "var(--fg)", color: "var(--bg)", borderRadius: "4px", padding: "1px 8px", marginLeft: "8px", font: "inherit", fontSize: "12px" },
  ".cm-panels": { backgroundColor: "var(--bg)", color: "var(--fg)", borderColor: "var(--line)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--line)" },
  ".cm-search": { fontSize: "13px", padding: "6px 8px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" },
  ".cm-search input, .cm-search button, .cm-search label": { fontSize: "13px", margin: "0" },
  ".cm-textfield": { backgroundColor: "transparent", color: "var(--fg)", border: "1px solid var(--line)", borderRadius: "4px", padding: "3px 6px" },
  ".cm-button": { backgroundImage: "none", backgroundColor: "var(--tint)", color: "var(--fg)", border: "none", borderRadius: "4px", padding: "3px 8px" },
  ".cm-search [name=close]": { color: "var(--muted)" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--hl-number) 25%, transparent)", outline: "none" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "color-mix(in srgb, var(--hl-number) 50%, transparent)" },
});

/** The extras, for every language. */
export function editorExtras(): Extension {
  return [rainbowBrackets, inlineDiagnostics, extrasTheme, EditorView.clickAddsSelectionRange.of((e) => e.altKey)];
}
