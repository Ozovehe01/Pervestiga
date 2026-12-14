"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import CodeMirror, { EditorView, keymap, Prec, type Extension } from "@uiw/react-codemirror";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { setDiagnostics } from "@codemirror/lint";
import type { Tag } from "@lezer/highlight";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";
import { apiHover } from "@/lib/code/cm-assist";
import { editorExtras } from "@/lib/code/cm-extras";
import { languageSettings, loadGrammar } from "@/lib/code/cm-languages";
import { completionFor, pythonIntel, warmPythonIntel } from "@/lib/code/cm-python-intel";
import { canFormat, formatCode } from "@/lib/code/format";
import { CODE_TOKENS } from "@/lib/code/code-theme";
import { errorLineField, lintFor, setErrorLine } from "@/lib/code/cm-run";
import { CodeKeys } from "./code-keys";

// Theme from the app's CSS variables, so it follows light/dark. Built for people writing code by
// hand: line numbers, folding and indent guides in a quiet gutter, the active line shown only while
// editing, brackets that pair up, and completion / docs / signature panels that read like the app.
const baseTheme = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--fg)" },
  ".cm-content": { caretColor: "var(--fg)", padding: "12px 0" },
  ".cm-cursor": { borderLeftColor: "var(--fg)", borderLeftWidth: "2px" },
  ".cm-line": { padding: "0 8px 0 4px" },
  ".cm-gutters": { backgroundColor: "transparent", border: "none", color: "var(--faint)" },
  ".cm-lineNumbers .cm-gutterElement": { fontFamily: "var(--font-mono)", fontSize: "12px", padding: "0 6px 0 0", minWidth: "2.2ch", fontVariantNumeric: "tabular-nums" },
  "&.cm-focused .cm-activeLineGutter": { color: "var(--fg)", backgroundColor: "transparent" },
  ".cm-activeLineGutter": { backgroundColor: "transparent" },
  ".cm-activeLine": { backgroundColor: "transparent" },
  "&.cm-focused .cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--fg) 4%, transparent)" },
  ".cm-foldGutter .cm-gutterElement": { padding: "0 4px", cursor: "pointer", opacity: "0", transition: "opacity 120ms" },
  "&:hover .cm-foldGutter .cm-gutterElement, &.cm-focused .cm-foldGutter .cm-gutterElement": { opacity: "1" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--tint)", border: "none", color: "var(--muted)", padding: "0 6px", borderRadius: "4px" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in srgb, var(--fg) 14%, transparent) !important",
  },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in srgb, var(--fg) 8%, transparent)" },
  ".cm-placeholder": { color: "var(--faint)" },
  ".cm-matchingBracket": { backgroundColor: "var(--tint)", outline: "1px solid var(--line)", color: "inherit" },
  ".cm-nonmatchingBracket": { backgroundColor: "transparent", color: "var(--danger, #c0392b)", textDecoration: "underline wavy" },
  ".cm-tooltip": { backgroundColor: "var(--bg)", border: "1px solid var(--line)", borderRadius: "8px", boxShadow: "0 8px 24px rgb(0 0 0 / 0.12)", overflow: "hidden" },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", fontSize: "13px", maxHeight: "16em" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "3px 10px 3px 6px", display: "flex", alignItems: "center", gap: "6px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--tint)", color: "var(--fg)" },
  ".cm-completionIcon": { width: "1.1em", opacity: "0.55", fontSize: "11px", padding: "0", textAlign: "center" },
  ".cm-completionLabel": { flex: "1" },
  ".cm-completionDetail": { color: "var(--faint)", fontStyle: "normal", marginLeft: "12px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "22ch" },
  ".cm-completionMatchedText": { textDecoration: "none", fontWeight: "600" },
  ".cm-completionInfo": { padding: "0", maxWidth: "min(460px, 80vw)" },
  ".cm-intelDoc, .cm-sigHelp": { padding: "8px 10px", maxWidth: "min(520px, 85vw)", maxHeight: "18em", overflow: "auto" },
  ".cm-intelSig": { fontFamily: "var(--font-mono)", fontSize: "12.5px", color: "var(--fg)", whiteSpace: "pre-wrap", wordBreak: "break-word" },
  ".cm-intelBody": { marginTop: "6px", fontSize: "12.5px", lineHeight: "1.5", color: "var(--muted)", whiteSpace: "pre-wrap" },
  ".cm-sigDoc": { maxHeight: "7.5em", overflow: "hidden" },
  ".cm-sigActive": { fontWeight: "700", textDecoration: "underline", textUnderlineOffset: "3px" },
  ".cm-rename": { display: "flex", alignItems: "center", gap: "8px", padding: "4px 6px" },
  ".cm-rename input": { fontFamily: "var(--font-mono)", fontSize: "13px", background: "var(--raise, transparent)", color: "var(--fg)", border: "1px solid var(--line)", borderRadius: "4px", padding: "2px 6px", outline: "none", width: "16ch" },
  ".cm-rename span": { fontSize: "11px", color: "var(--faint)" },
  ".cm-lintRange-warning": { backgroundImage: "none", textDecoration: "underline wavy color-mix(in srgb, var(--hl-number) 70%, transparent)", textUnderlineOffset: "3px" },
  ".cm-lintRange-error": { backgroundImage: "none", textDecoration: "underline wavy var(--danger, #c0392b)", textUnderlineOffset: "3px" },
  ".cm-diagnostic": { fontSize: "12.5px", padding: "6px 10px", borderLeftWidth: "3px" },
});

// Indent guides: hairlines at each level, the current block's a shade darker.
const indentGuides = indentationMarkers({
  thickness: 1,
  markerType: "codeOnly",
  colors: {
    light: "color-mix(in srgb, var(--fg) 9%, transparent)",
    activeLight: "color-mix(in srgb, var(--fg) 22%, transparent)",
    dark: "color-mix(in srgb, var(--fg) 9%, transparent)",
    activeDark: "color-mix(in srgb, var(--fg) 22%, transparent)",
  },
});

const highlight = syntaxHighlighting(HighlightStyle.define(CODE_TOKENS.map((tok) => ({ ...tok, tag: tok.tag as Tag | Tag[] }))));

// Code is not prose: no capitalisation, autocorrect, suggestions or spellcheck on mobile keyboards.
const codeInput = (label: string) =>
  EditorView.contentAttributes.of({
    "aria-label": label,
    autocapitalize: "off",
    autocorrect: "off",
    autocomplete: "off",
    spellcheck: "false",
    inputmode: "text",
  });

function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarse(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return coarse;
}

export function CodeEditor({
  value,
  onChange,
  language,
  label,
  errorLine = null,
  onFixable,
  onRun,
}: {
  value: string;
  onChange: (v: string) => void;
  language: string;
  label: string;
  /** 1-based line to highlight after a failed run; cleared by the next edit. */
  errorLine?: number | null;
  /** Count of issues the linter can fix automatically. */
  onFixable?: (n: number) => void;
  /** Shift+Enter or Ctrl/Cmd+Enter: run the cell (as in Jupyter and most notebooks). */
  onRun?: () => void;
}) {
  const [grammar, setGrammar] = useState<Extension>([]);
  const [view, setView] = useState<EditorView | null>(null);
  const [focused, setFocused] = useState(false);
  // Lint starts once the block is touched, so just reading a note never downloads a linter.
  const [touched, setTouched] = useState(false);
  const coarse = useCoarsePointer();
  // Jedi (a second Python in the browser) on devices with a mouse; phones keep the light completion.
  const smart = !coarse;
  const fixableRef = useRef(onFixable);
  fixableRef.current = onFixable;
  const runRef = useRef(onRun);
  runRef.current = onRun;

  useEffect(() => {
    view?.dispatch({ effects: setErrorLine.of(errorLine) });
  }, [view, errorLine]);

  // Another language: the old one's lint problems go (its linter is gone and wouldn't clear them).
  useEffect(() => {
    view?.dispatch(setDiagnostics(view.state, []));
  }, [view, language]);

  useEffect(() => {
    let live = true;
    setGrammar([]);
    void loadGrammar(language).then((ext) => live && setGrammar(ext));
    return () => {
      live = false;
    };
  }, [language]);

  const extensions = useMemo(
    () => [
      baseTheme,
      highlight,
      grammar,
      languageSettings(language),
      codeInput(label),
      errorLineField,
      indentGuides,
      editorExtras(),
      completionFor(language, smart),
      language === "python" ? (smart ? pythonIntel() : []) : apiHover(language),
      Prec.highest(
        keymap.of(
          [
            ...["Shift-Enter", "Mod-Enter"].map((key) => ({
              key,
              run: () => {
                if (!runRef.current) return false;
                runRef.current();
                return true;
              },
            })),
            // Shift+Alt+F formats the cell (as in VS Code), for every language that has a formatter.
            {
              key: "Shift-Alt-f",
              run: (v: EditorView) => {
                if (!canFormat(language)) return false;
                const before = v.state.doc.toString();
                void formatCode(language, before).then((after) => {
                  if (after === null || after === before || v.state.doc.toString() !== before) return;
                  v.dispatch({ changes: { from: 0, to: before.length, insert: after }, userEvent: "format" });
                });
                return true;
              },
            },
          ],
        ),
      ),
      touched ? lintFor(language, (n) => fixableRef.current?.(n)) : [],
      EditorView.focusChangeEffect.of((_state, focusing) => {
        setFocused(focusing);
        if (focusing) setTouched(true);
        if (focusing && smart && language === "python") warmPythonIntel(_state.doc.toString());
        return null;
      }),
    ],
    [grammar, language, label, touched, smart],
  );

  return (
    <>
      <CodeMirror
        value={value}
        onChange={onChange}
        onCreateEditor={setView}
        theme="none"
        extensions={extensions}
        minHeight="72px"
        placeholder="Code"
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: true,
          highlightActiveLineGutter: true,
          highlightSelectionMatches: true,
          // Ours (cm-python-intel completionFor): Tab accepts, Jedi for Python.
          autocompletion: false,
          closeBrackets: true,
          bracketMatching: true,
          indentOnInput: true,
          searchKeymap: true,
        }}
        indentWithTab
      />
      {coarse && focused && view && <CodeKeys view={view} language={language} />}
    </>
  );
}
