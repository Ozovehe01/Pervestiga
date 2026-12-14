"use client";
// Python intelligence in the code editor, from Jedi (public/workers/py-intel.js, its own Pyodide):
//   - completion that knows the cell's names and the libraries it imports, with signatures and docs;
//   - signature help: the call the cursor is in, its parameters, the current one in bold;
//   - docs on hover;
//   - F2 renames a name everywhere in the cell; F12 or Mod+click goes to where a name is defined.
// It also formats Fortran (fprettify, in the same Pyodide) for format.ts.
// Jedi starts on the first focus of a Python cell and is used on devices with a mouse; until it is
// ready (or where it isn't used) completion falls back to the grammar's own (names in the cell).
import { autocompletion, acceptCompletion, completionStatus, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { Prec, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { snippetSource } from "./cm-assist";
import { EditorView, hoverTooltip, keymap, showTooltip, ViewPlugin, type Tooltip, type ViewUpdate } from "@codemirror/view";

// ------------------------------------------------------------------ the worker

type Op = "warm" | "complete" | "doc" | "signatures" | "hover" | "rename" | "goto" | "fortran";
let worker: Worker | null = null;
let failed = false;
let warm = false;
let nextId = 1;
const waiting = new Map<number, (r: { ok: boolean; result?: unknown }) => void>();

function intel(): Worker | null {
  if (failed || typeof Worker === "undefined") return null;
  if (!worker) {
    try {
      worker = new Worker("/workers/py-intel.js");
    } catch {
      failed = true;
      return null;
    }
    worker.onmessage = ({ data }) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
    worker.onerror = () => {
      failed = true;
      for (const done of waiting.values()) done({ ok: false });
      waiting.clear();
    };
  }
  return worker;
}

/** Asks Jedi; null on any failure or after `ms` (a stale answer is worth nothing in an editor). */
function ask<T>(op: Op, payload: Record<string, unknown>, ms = 4000): Promise<T | null> {
  const w = intel();
  if (!w) return Promise.resolve(null);
  const id = nextId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      resolve(null);
    }, ms);
    waiting.set(id, (r) => {
      clearTimeout(timer);
      resolve(r.ok ? ((r.result as T) ?? null) : null);
    });
    w.postMessage({ id, op, ...payload });
  });
}

/**
 * Starts Jedi in the background on focus of a Python cell, and installs the libraries the cell
 * imports, so the first completion is quick and already knows them.
 */
export function warmPythonIntel(code = ""): void {
  warm = true;
  void ask<boolean>("warm", { code }, 120_000);
}

const where = (state: EditorState, pos: number) => {
  const line = state.doc.lineAt(pos);
  return { code: state.doc.toString(), line: line.number, col: pos - line.from };
};

const inComment = (state: EditorState, pos: number) => {
  const node = syntaxTree(state).resolveInner(pos, -1);
  return node.name === "Comment";
};

// ------------------------------------------------------------------ completion

const KIND: Record<string, Completion["type"]> = {
  function: "function",
  class: "class",
  module: "namespace",
  instance: "variable",
  statement: "variable",
  param: "variable",
  keyword: "keyword",
  property: "property",
  path: "text",
};

function docNode(signature: string, doc: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "cm-intelDoc";
  if (signature) {
    const sig = document.createElement("div");
    sig.className = "cm-intelSig";
    sig.textContent = signature;
    box.appendChild(sig);
  }
  if (doc) {
    const body = document.createElement("div");
    body.className = "cm-intelBody";
    body.textContent = doc;
    box.appendChild(body);
  }
  return box;
}

/** The grammar's own completion (names in the cell, keywords): what shows until Jedi answers. */
async function fallback(ctx: CompletionContext): Promise<CompletionResult | null> {
  for (const src of ctx.state.languageDataAt<CompletionSource>("autocomplete", ctx.pos)) {
    if (typeof src !== "function") continue;
    const r = await src(ctx);
    if (r) return r;
  }
  return null;
}

const jediCompletion: CompletionSource = async (ctx) => {
  const word = ctx.matchBefore(/[A-Za-z_][\w]*$/);
  const afterDot = /\.\s*$/.test(ctx.state.sliceDoc(Math.max(0, (word?.from ?? ctx.pos) - 2), word?.from ?? ctx.pos));
  if (!ctx.explicit && !word && !afterDot) return null;
  if (inComment(ctx.state, ctx.pos)) return null;
  const from = word?.from ?? ctx.pos;
  // Cold Jedi (first seconds after the page opens): the grammar's names now, Jedi from then on.
  const items = await ask<{ label: string; type: string; apply: string }[]>("complete", where(ctx.state, ctx.pos), warm ? 2500 : 600);
  if (ctx.aborted) return null;
  if (!items) return fallback(ctx);
  if (!items.length) return null;
  return {
    from,
    validFor: /^[\w]*$/,
    options: items.map((c, i): Completion => ({
      label: c.label,
      type: KIND[c.type] ?? "variable",
      apply: c.apply && c.apply !== c.label ? c.apply : undefined,
      boost: c.label.startsWith("_") ? -10 : 0,
      info: async () => {
        const d = await ask<{ signature: string; doc: string }>("doc", { index: i }, 6000);
        return d && (d.signature || d.doc) ? docNode(d.signature, d.doc) : null;
      },
    })),
  };
};

// ------------------------------------------------------------------ signature help

interface Sig {
  label: string;
  params: string[];
  index: number;
  doc: string;
}

const setSigs = StateEffect.define<{ pos: number; sigs: Sig[] } | null>();

function sigTooltip(pos: number, sigs: Sig[]): Tooltip {
  return {
    pos,
    above: true,
    strictSide: false,
    arrow: false,
    create: () => {
      const dom = document.createElement("div");
      dom.className = "cm-sigHelp";
      const s = sigs[0]!;
      const head = document.createElement("div");
      head.className = "cm-intelSig";
      // name(param, param, …) with the current parameter in bold.
      const open = s.label.indexOf("(");
      head.append(document.createTextNode(open >= 0 ? s.label.slice(0, open + 1) : s.label + "("));
      s.params.forEach((p, i) => {
        if (i) head.append(document.createTextNode(", "));
        const span = document.createElement("span");
        span.textContent = p;
        if (i === s.index) span.className = "cm-sigActive";
        head.append(span);
      });
      const close = s.label.lastIndexOf(")");
      head.append(document.createTextNode(close >= 0 ? s.label.slice(close) : ")"));
      dom.appendChild(head);
      if (s.doc) {
        const body = document.createElement("div");
        body.className = "cm-intelBody cm-sigDoc";
        body.textContent = s.doc;
        dom.appendChild(body);
      }
      return { dom };
    },
  };
}

const sigField = StateField.define<{ pos: number; sigs: Sig[] } | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setSigs)) return e.value;
    if (!value) return value;
    return tr.docChanged ? { ...value, pos: tr.changes.mapPos(value.pos) } : value;
  },
  provide: (f) => showTooltip.compute([f], (state) => {
    const v = state.field(f);
    return v && v.sigs.length ? sigTooltip(v.pos, v.sigs) : null;
  }),
});

/** True when the cursor is inside an unclosed "(" of the current statement (a cheap test before asking Jedi). */
function inCall(state: EditorState, pos: number): boolean {
  const text = state.sliceDoc(Math.max(0, pos - 3000), pos);
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === ")" || ch === "]" || ch === "}") depth++;
    else if (ch === "[" || ch === "{") depth = Math.max(0, depth - 1);
    else if (ch === "(") {
      if (depth === 0) return true;
      depth--;
    }
  }
  return false;
}

const sigPlugin = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | undefined;
    seq = 0;
    constructor(readonly view: EditorView) {}
    update(u: ViewUpdate) {
      if (!(u.docChanged || u.selectionSet || u.focusChanged)) return;
      clearTimeout(this.timer);
      const { state } = u.view;
      const sel = state.selection.main;
      const open = state.field(sigField, false);
      if (!u.view.hasFocus || !sel.empty || !inCall(state, sel.head) || inComment(state, sel.head)) {
        if (open) queueMicrotask(() => this.view.dispatch({ effects: setSigs.of(null) }));
        return;
      }
      const seq = ++this.seq;
      this.timer = setTimeout(async () => {
        const s = this.view.state;
        const pos = s.selection.main.head;
        const sigs = await ask<Sig[]>("signatures", where(s, pos), 6000);
        if (seq !== this.seq) return;
        this.view.dispatch({ effects: setSigs.of(sigs && sigs.length ? { pos, sigs } : null) });
      }, 140);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

// ------------------------------------------------------------------ hover

const hover = hoverTooltip(
  async (view, pos) => {
    const word = view.state.wordAt(pos);
    if (!word || inComment(view.state, pos)) return null;
    const r = await ask<{ signature: string; doc: string }>("hover", where(view.state, Math.max(word.from, word.to - 1)), 9000);
    if (!r || (!r.signature && !r.doc)) return null;
    return { pos: word.from, end: word.to, above: true, create: () => ({ dom: docNode(r.signature, r.doc) }) };
  },
  { hoverTime: 400 },
);

// ------------------------------------------------------------------ rename (F2)

const setRename = StateEffect.define<{ from: number; to: number } | null>();

const renameField = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setRename)) return e.value;
    return tr.docChanged ? null : v;
  },
  provide: (f) => showTooltip.compute([f], (state) => {
    const v = state.field(f);
    if (!v) return null;
    return {
      pos: v.from,
      above: false,
      create: (view) => {
        const dom = document.createElement("div");
        dom.className = "cm-rename";
        const input = document.createElement("input");
        input.value = state.sliceDoc(v.from, v.to);
        input.setAttribute("aria-label", "New name");
        input.spellcheck = false;
        input.autocapitalize = "off";
        const close = () => {
          view.dispatch({ effects: setRename.of(null) });
          view.focus();
        };
        input.onkeydown = async (e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          } else if (e.key === "Enter") {
            e.preventDefault();
            const name = input.value.trim();
            const s = view.state;
            const code = await ask<string>("rename", { ...where(s, v.from), name }, 4000);
            if (code !== null && view.state.doc.toString() === s.doc.toString() && code !== s.doc.toString()) {
              view.dispatch({ changes: { from: 0, to: s.doc.length, insert: code }, userEvent: "rename" });
            }
            close();
          }
        };
        input.onblur = () => setTimeout(() => view.state.field(renameField, false) && close(), 0);
        dom.append(input);
        const hint = document.createElement("span");
        hint.textContent = "Enter to rename everywhere";
        dom.append(hint);
        return {
          dom,
          mount: () => {
            input.focus();
            input.select();
          },
        };
      },
    };
  }),
});

/** F12 / Mod+click: to where the name under the cursor is defined in the cell. */
async function goToDefinition(view: EditorView, pos: number): Promise<void> {
  const word = view.state.wordAt(pos);
  if (!word) return;
  const at = await ask<{ line: number; col: number }>("goto", where(view.state, Math.max(word.from, word.to - 1)), 3000);
  if (!at || at.line > view.state.doc.lines) return;
  const line = view.state.doc.line(at.line);
  const target = Math.min(line.from + at.col, line.to);
  view.dispatch({ selection: { anchor: target, head: Math.min(target + word.to - word.from, line.to) }, scrollIntoView: true });
  view.focus();
}

function startRename(view: EditorView): boolean {
  const word = view.state.wordAt(view.state.selection.main.head);
  if (!word) return false;
  view.dispatch({ effects: setRename.of({ from: word.from, to: word.to }) });
  return true;
}

// ------------------------------------------------------------------ Fortran formatting

/** Fortran formatted by fprettify (in this worker's Pyodide); null when it can't. */
export function formatFortran(code: string): Promise<string | null> {
  return ask<string>("fortran", { code }, 60_000);
}

// ------------------------------------------------------------------ together

/** Completion for any language: Tab accepts like Enter; for Python with `smart`, Jedi. */
export function completionFor(language: string, smart: boolean): Extension {
  const jedi = language === "python" && smart;
  return [
    autocompletion({
      // Jedi replaces the grammar's completion, so Python's snippets come along explicitly.
      ...(jedi ? { override: [jediCompletion, snippetSource("python")] } : {}),
      icons: true,
      maxRenderedOptions: 80,
      addToOptions: [],
    }),
    // Above Tab-indents (indentWithTab), so Tab takes the completion when the list is open.
    Prec.highest(keymap.of([{ key: "Tab", run: (v) => completionStatus(v.state) === "active" && acceptCompletion(v) }])),
  ];
}

/** Signature help, hover docs and F2 rename, for Python with Jedi. */
export function pythonIntel(): Extension {
  return [
    sigField,
    sigPlugin,
    hover,
    renameField,
    // Mod+click a name to go to its definition (as in VS Code); plain clicks are untouched.
    EditorView.domEventHandlers({
      mousedown: (e, view) => {
        if (!(e.metaKey || e.ctrlKey) || e.button !== 0) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos === null || !view.state.wordAt(pos)) return false;
        e.preventDefault();
        void goToDefinition(view, pos);
        return true;
      },
    }),
    keymap.of([
      { key: "F2", run: startRename },
      { key: "F12", run: (v) => (void goToDefinition(v, v.state.selection.main.head), true) },
      { key: "Escape", run: (v) => (v.state.field(sigField, false) ? (v.dispatch({ effects: setSigs.of(null) }), true) : false) },
    ]),
  ];
}
