// Python code intelligence for the editor: Jedi in its own Pyodide, apart from the runner
// (python.js), so a long run never blocks completion and completion never touches a run.
// Static file (not bundled) so the Pyodide CDN script can be importScripts()-ed; the CDN files are
// the runner's and cached by the browser, so this costs no second download.
//
// Each cell runs as its own process, so Jedi sees only the cell being edited, plus stubs for what
// every run gets without importing it (log, display, save_data: pv_capture.py). The libraries the
// cell imports that Pyodide ships (numpy, pandas, scikit-learn, matplotlib…) are installed here on
// first sight, not imported, so Jedi can read their code and docstrings.
//
// Messages: { id, op, code, line, col, ... } with line 1-based and col 0-based, in the cell's
// coordinates. Answers: { id, ok: true, result } or { id, ok: false, error }.
//   complete            -> [{ label, type, detail }]       (kept for "doc")
//   doc { index }       -> { signature, doc }              (of the last completion list)
//   signatures          -> [{ label, params, index, doc }] (the call the cursor is in)
//   hover               -> { signature, doc } | null
//   rename { name }     -> new code | null
//   goto                -> { line, col } in the cell | null (a name defined in the cell)
//   fortran             -> the code formatted by fprettify | null (installed from PyPI on first use)
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.29.3/full/";

// Stubs for the run's built-ins. Kept on one line each where possible; PRELUDE_LINES shifts lines.
const PRELUDE = `def log(*mappings, **values):
    """Record scalar metrics or settings for this run, e.g. log(accuracy=0.96, lr=0.01) or log({"accuracy": 0.96}).
    They show on the run and build the note's Runs table. Numbers, text and true/false only."""
def display(*objs):
    """Show each object as a rich output (table, chart, image) when it is one; print it otherwise."""
def save_data(path, name=None):
    """Put a file this cell made or downloaded into your Data library, e.g. save_data("N87.h5") or
    save_data("raw/data.csv", name="clean.csv"). Every later cell, in any note, opens it by name."""
`;
const PRELUDE_LINES = PRELUDE.split("\n").length - 1;

const PY = `
import jedi, re
jedi.settings.case_insensitive_completion = False
_last = []

def _script(code):
    return jedi.Script(code)

def _short(doc, n=1800):
    doc = (doc or "").strip()
    return doc if len(doc) <= n else doc[:n].rstrip() + "\\n…"

def _sig_text(s):
    try:
        return s.to_string()
    except Exception:
        return s.name

def pv_complete(code, line, col):
    global _last
    out = []
    comps = _script(code).complete(line, col)
    _last = comps[:300]
    for c in _last:
        out.append([c.name, c.type, c.name_with_symbols])
    return out

def pv_doc(i):
    if i < 0 or i >= len(_last):
        return None
    c = _last[i]
    sig = ""
    try:
        sigs = c.get_signatures()
        if sigs:
            sig = _sig_text(sigs[0])
    except Exception:
        pass
    try:
        doc = c.docstring(raw=True)
    except Exception:
        doc = ""
    return [sig, _short(doc)]

def pv_signatures(code, line, col):
    out = []
    for s in _script(code).get_signatures(line, col)[:3]:
        params = [p.to_string() for p in s.params]
        try:
            doc = s.docstring(raw=True)
        except Exception:
            doc = ""
        out.append([_sig_text(s), params, s.index if s.index is not None else -1, _short(doc, 700)])
    return out

def pv_hover(code, line, col):
    sc = _script(code)
    names = sc.help(line, col) or sc.infer(line, col)
    if not names:
        return None
    n = names[0]
    sig = ""
    try:
        sigs = n.get_signatures()
        if sigs:
            sig = _sig_text(sigs[0])
    except Exception:
        pass
    if not sig:
        sig = (n.type + " " + (n.full_name or n.name)) if n.type else n.name
    try:
        doc = n.docstring(raw=True)
    except Exception:
        doc = ""
    if not doc and not sig:
        return None
    return [sig, _short(doc)]

def pv_goto(code, line, col):
    for n in _script(code).goto(line, col, follow_imports=False):
        if n.module_path is None and n.line is not None:
            return [n.line, n.column]
    return None

def pv_fortran(code):
    import io, fprettify
    out = io.StringIO()
    fprettify.reformat_ffile(io.StringIO(code), out, indent_size=2, impose_whitespace=True, impose_indent=True, orig_filename="cell.f90")
    return out.getvalue()

def pv_rename(code, line, col, name):
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
        return None
    ref = _script(code).rename(line, col, new_name=name)
    for path, changed in ref.get_changed_files().items():
        return changed.get_new_code()
    return None
`;

let ready = null;
const installed = new Set();
const IMPORT_RE = /^\s*(?:from\s+([A-Za-z_][\w]*)|import\s+([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_][\w]*)*))/gm;

function load() {
  if (!ready) {
    importScripts(PYODIDE + "pyodide.js");
    ready = self.loadPyodide({ indexURL: PYODIDE }).then(async (py) => {
      await py.loadPackage(["jedi"], { messageCallback: () => {} });
      py.runPython(PY);
      return py;
    });
    ready.catch(() => (ready = null));
  }
  return ready;
}

/**
 * Installs (not imports) the Pyodide packages the code imports, once each, so Jedi can read them.
 * Not awaited by requests: completion answers now from what is there, and knows the library a few
 * seconds later, instead of waiting on a download.
 */
async function installFor(py, code) {
  const roots = new Set();
  for (const m of code.matchAll(IMPORT_RE)) {
    if (m[1]) roots.add(m[1]);
    if (m[2]) for (const r of m[2].split(",")) roots.add(r.trim());
  }
  const fresh = [...roots].filter((r) => !installed.has(r));
  if (!fresh.length) return;
  fresh.forEach((r) => installed.add(r));
  try {
    // Pyodide maps import names (sklearn) to its packages (scikit-learn) and skips what it doesn't ship.
    await py.loadPackagesFromImports(fresh.map((r) => `import ${r}`).join("\n"), { messageCallback: () => {} });
  } catch {
    /* a package it can't fetch: completion still works for everything else */
  }
}

let busy = Promise.resolve();

self.onmessage = ({ data }) => {
  const { id, op } = data;
  // One at a time: Jedi isn't re-entrant, and an older answer is useless once a newer one is asked.
  busy = busy.then(async () => {
    try {
      const py = await load();
      const code = PRELUDE + (data.code ?? "");
      const line = (data.line ?? 1) + PRELUDE_LINES;
      const col = data.col ?? 0;
      let result = null;
      const call = (fn, ...args) => {
        const r = py.globals.get(fn)(...args);
        const js = r && typeof r.toJs === "function" ? r.toJs() : r;
        if (r && typeof r.destroy === "function") r.destroy();
        return js;
      };
      if (data.code) void installFor(py, data.code);
      if (op === "warm") result = true;
      else if (op === "complete") {
        result = (call("pv_complete", code, line, col) || []).map(([label, type, apply]) => ({ label, type, apply }));
      } else if (op === "doc") {
        const r = call("pv_doc", data.index);
        result = r ? { signature: r[0], doc: r[1] } : null;
      } else if (op === "signatures") {
        result = (call("pv_signatures", code, line, col) || []).map(([label, params, index, doc]) => ({ label, params, index, doc }));
      } else if (op === "hover") {
        const r = call("pv_hover", code, line, col);
        result = r ? { signature: r[0], doc: r[1] } : null;
      } else if (op === "fortran") {
        if (!installed.has("@fprettify")) {
          await py.loadPackage(["micropip"], { messageCallback: () => {} });
          await py.runPythonAsync("import micropip\nawait micropip.install('fprettify==0.3.7')");
          installed.add("@fprettify");
        }
        const r = call("pv_fortran", data.code ?? "");
        result = typeof r === "string" ? r : null;
      } else if (op === "goto") {
        const r = call("pv_goto", code, line, col);
        result = r && r[0] > PRELUDE_LINES ? { line: r[0] - PRELUDE_LINES, col: r[1] } : null;
      } else if (op === "rename") {
        const r = call("pv_rename", code, line, col, data.name);
        result = typeof r === "string" && r.startsWith(PRELUDE) ? r.slice(PRELUDE.length) : null;
      }
      self.postMessage({ id, ok: true, result });
    } catch (e) {
      self.postMessage({ id, ok: false, error: String((e && e.message) || e).slice(-600) });
    }
  });
};
