"use client";
// Ruff (WASM) for Python lint and autofix. Loaded on first use; the 10 MB wasm
// is served from /vendor (copied at build time) and cached by the service worker.
import type { Diagnostic as RuffDiagnostic, Workspace } from "@astral-sh/ruff-wasm-web";
import { applyEdits, type Edit } from "./ruff-fix";
import { shellLines, terminalCommand, withoutMagics } from "./shell-lines";

export type { RuffDiagnostic };

const SETTINGS = {
  "line-length": 100,
  "indent-width": 4,
  // Real problems only (pyflakes, syntax, bugbear); no style or import-order noise.
  lint: { select: ["E4", "E7", "E9", "F", "B"] },
};

let workspace: Promise<Workspace> | null = null;

function load(): Promise<Workspace> {
  workspace ??= (async () => {
    const ruff = await import("@astral-sh/ruff-wasm-web");
    await ruff.default({ module_or_path: "/vendor/ruff_wasm_bg.wasm" });
    return new ruff.Workspace(SETTINGS, ruff.PositionEncoding.Utf16);
  })();
  workspace.catch(() => (workspace = null));
  return workspace;
}

export async function ruffCheck(code: string): Promise<RuffDiagnostic[]> {
  const plain = withoutMagics(code);
  const found = (await load()).check(plain) as RuffDiagnostic[];
  // An import after its own pip install is where it belongs.
  return plain === code ? found : found.filter((d) => d.code !== "E402");
}

/** The code formatted by Ruff (Black-compatible); null when it can't be parsed, so nothing changes. */
export async function ruffFormat(code: string): Promise<string | null> {
  try {
    return (await load()).format(code);
  } catch {
    return null;
  }
}

/** Applies every available fix, re-checking until nothing more is fixable (max 5 passes). */
export async function ruffFixAll(code: string): Promise<string> {
  let text = code;
  for (let pass = 0; pass < 5; pass++) {
    // A shell line isn't Python: nothing on it is changed.
    const shell = new Set(shellLines(text).all);
    const edits: Edit[] = (await ruffCheck(text)).flatMap((d) => d.fix?.edits ?? []).filter((e) => !shell.has(e.location.row - 1) && !shell.has(e.end_location.row - 1));
    if (!edits.length) break;
    const next = applyEdits(text, edits);
    if (next === text) break;
    text = next;
  }
  return text;
}

// ------------------------------------------------------------------ the guard before a run

/** What the Assistant's code is checked for before it runs: code that can't run as written. */
const GUARD = {
  "line-length": 100,
  // Syntax errors, undefined names (each cell is a fresh process: a name made in another cell is
  // undefined here) and __all__ naming what isn't there. Nothing a working program could trip.
  lint: { select: ["E9", "F821", "F822"] },
  // What every run gets without importing it (pv_capture.py sets these on builtins).
  builtins: ["display", "log", "save_data"],
};

let guardSpace: Promise<Workspace> | null = null;

/** A problem that stops the code from running, as the agent reads it. */
export interface GuardProblem {
  line: number;
  message: string;
}

/**
 * The problems that would make Python code fail as soon as it runs; [] when it looks runnable or the
 * checker can't load (the run itself reports then).
 */
export async function guardPython(code: string): Promise<GuardProblem[]> {
  const typed = terminalCommand(code);
  if (typed) return [{ line: typed.line, message: typed.message }];
  try {
    guardSpace ??= (async () => {
      const ruff = await import("@astral-sh/ruff-wasm-web");
      await ruff.default({ module_or_path: "/vendor/ruff_wasm_bg.wasm" });
      return new ruff.Workspace(GUARD, ruff.PositionEncoding.Utf16);
    })();
    guardSpace.catch(() => (guardSpace = null));
    const found = ((await guardSpace).check(withoutMagics(code)) as RuffDiagnostic[]).map((d) => ({ line: d.start_location.row, message: d.message }));
    // A name used many times is one problem.
    return found.filter((p, i) => found.findIndex((q) => q.message === p.message) === i).slice(0, 8);
  } catch {
    return [];
  }
}
