"use client";
// Completion and hover docs for every language, from lang-api.ts and the cell itself:
//   - keywords, and the language's common functions with their signature and a line of docs;
//   - snippets (for, if, function…), whose fields Tab steps through;
//   - names already used in the cell (variables, functions), like an IDE's word suggestions.
// Python adds Jedi on top (cm-python-intel.ts); its grammar already completes the cell's names.
import { snippetCompletion, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { hoverTooltip } from "@codemirror/view";
import { apiDoc, apiFor, snippetsFor } from "./lang-api";
import { languageConfig } from "./languages";

const WORD = /[A-Za-z_][\w.]*$/;

function docDom(signature: string, doc: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "cm-intelDoc";
  const sig = document.createElement("div");
  sig.className = "cm-intelSig";
  sig.textContent = signature;
  box.appendChild(sig);
  if (doc) {
    const body = document.createElement("div");
    body.className = "cm-intelBody";
    body.textContent = doc;
    box.appendChild(body);
  }
  return box;
}

const inCommentOrString = (ctx: CompletionContext) => {
  const name = syntaxTree(ctx.state).resolveInner(ctx.pos, -1).name;
  return /Comment|String/.test(name);
};

/** Snippets of a language, as completions. */
export function snippetSource(language: string): CompletionSource {
  const options = snippetsFor(language).map((s) => snippetCompletion(s.template, { label: s.label, detail: s.detail, type: "keyword", boost: -2 }));
  return (ctx) => {
    if (!options.length) return null;
    const word = ctx.matchBefore(/[A-Za-z_]\w*$/);
    if (!word || (word.from === word.to && !ctx.explicit) || inCommentOrString(ctx)) return null;
    // A snippet starts a statement: only offer it with nothing but indent before the word.
    const line = ctx.state.doc.lineAt(word.from);
    if (ctx.state.sliceDoc(line.from, word.from).trim()) return null;
    return { from: word.from, options, validFor: /^\w*$/ };
  };
}

/** Distinct names in the code (3+ characters), most frequent first, without the one being typed. */
function wordsIn(text: string, typing: string): string[] {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]{2,}/g)) counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
  if (typing) {
    const n = (counts.get(typing) ?? 0) - 1;
    if (n <= 0) counts.delete(typing);
    else counts.set(typing, n);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 400).map(([w]) => w);
}

/** Keywords, the language's functions (signature + docs), snippets and the cell's own names. */
export function languageSource(language: string): CompletionSource {
  const cfg = languageConfig(language);
  const api = apiFor(language);
  const known = new Set<string>([...cfg.keywords, ...api.map((e) => e.name)]);
  const fixed: Completion[] = [
    // SQL's grammar completes its own keywords.
    ...(language === "sql" ? [] : cfg.keywords).map((label): Completion => ({ label, type: "keyword", boost: -1 })),
    ...api.map((e): Completion => ({
      label: e.name,
      type: /[(]/.test(e.signature) ? "function" : "variable",
      detail: e.signature.slice(e.name.length, e.name.length + 48) || undefined,
      info: () => docDom(e.signature, e.doc),
    })),
  ];
  const snippets = snippetSource(language);
  return async (ctx): Promise<CompletionResult | null> => {
    const word = ctx.matchBefore(WORD);
    if (!word && !ctx.explicit) return null;
    if (word && word.text.length < 1 && !ctx.explicit) return null;
    if (inCommentOrString(ctx)) return null;
    const from = word?.from ?? ctx.pos;
    const typing = word?.text ?? "";
    const local = wordsIn(ctx.state.doc.toString(), typing)
      .filter((w) => !known.has(w))
      .map((label): Completion => ({ label, type: "text", boost: 1 }));
    const snip = (await snippets(ctx)) as CompletionResult | null;
    // One entry per name and kind (a keyword and its snippet both show; the same keyword twice doesn't).
    const seen = new Set<string>();
    const options = [...local, ...fixed, ...(snip?.options ?? [])].filter((o) => {
      const key = `${o.label}\u0000${o.type}\u0000${o.detail ?? ""}`;
      return !seen.has(key) && (seen.add(key), true);
    });
    return { from, options, validFor: /^[\w.]*$/ };
  };
}

/** Docs on hover for the language's known functions (Python gets Jedi's instead). */
export function apiHover(language: string) {
  return hoverTooltip(
    (view, pos) => {
      const word = view.state.wordAt(pos);
      if (!word) return null;
      // C++ names like std::sort: take the qualifier too.
      let from = word.from;
      while (from >= 2 && view.state.sliceDoc(from - 2, from) === "::") {
        const prev = view.state.wordAt(from - 3);
        if (!prev) break;
        from = prev.from;
      }
      const entry = apiDoc(language, view.state.sliceDoc(from, word.to)) ?? apiDoc(language, view.state.sliceDoc(word.from, word.to));
      if (!entry) return null;
      return { pos: word.from, end: word.to, above: true, create: () => ({ dom: docDom(entry.signature, entry.doc) }) };
    },
    { hoverTime: 400 },
  );
}
