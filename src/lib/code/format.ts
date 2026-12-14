"use client";
// Format a code cell, per language, all in the browser and loaded on first use:
//   Python  Ruff (Black-compatible)         C, C++/CUDA  clang-format (Google style, 4 spaces)
//   Shell   shfmt                           SQL          sql-formatter
//   JSON    the browser's own parser        YAML         yaml (keeps comments)
//   Fortran fprettify (in the Jedi worker's Pyodide, cm-python-intel.ts)
// R, Julia and MATLAB have no browser formatter yet: canFormat() is false and Format isn't offered.
// A formatter that can't parse the code returns null, and the cell stays as it is.

const FORMATTERS = new Set(["python", "c", "cpp", "bash", "sql", "json", "yaml", "fortran"]);

export function canFormat(language: string): boolean {
  return FORMATTERS.has(language);
}

let clang: Promise<typeof import("@wasm-fmt/clang-format/web")> | null = null;
let shfmt: Promise<typeof import("@wasm-fmt/shfmt/web")> | null = null;

const CLANG_STYLE = "{BasedOnStyle: Google, IndentWidth: 4, ColumnLimit: 100, AllowShortFunctionsOnASingleLine: Empty}";

async function formatC(code: string, language: string): Promise<string> {
  clang ??= import("@wasm-fmt/clang-format/web").then(async (m) => {
    await m.default("/vendor/clang-format-23.1.1.wasm");
    return m;
  });
  clang.catch(() => (clang = null));
  const m = await clang;
  return m.format(code, language === "c" ? "cell.c" : "cell.cu", CLANG_STYLE);
}

async function formatShell(code: string): Promise<string> {
  shfmt ??= import("@wasm-fmt/shfmt/web").then(async (m) => {
    await m.default("/vendor/shfmt-0.2.7.wasm");
    return m;
  });
  shfmt.catch(() => (shfmt = null));
  return (await shfmt).format(code, "cell.sh", { indent: 2, switchCaseIndent: true });
}

async function formatSql(code: string): Promise<string> {
  const { format } = await import("sql-formatter");
  return format(code, { language: "sql", tabWidth: 2, keywordCase: "upper" });
}

async function formatYaml(code: string): Promise<string | null> {
  const { parseDocument } = await import("yaml");
  const doc = parseDocument(code);
  if (doc.errors.length) return null;
  return doc.toString({ indent: 2, lineWidth: 0 });
}

/** The cell's code formatted, or null when its language has no formatter or the code doesn't parse. */
export async function formatCode(language: string, code: string): Promise<string | null> {
  if (!code.trim()) return null;
  try {
    let out: string | null;
    switch (language) {
      case "python":
        out = await (await import("../run/ruff")).ruffFormat(code);
        break;
      case "c":
      case "cpp":
        out = await formatC(code, language);
        break;
      case "bash":
        out = await formatShell(code);
        break;
      case "sql":
        out = await formatSql(code);
        break;
      case "json":
        out = JSON.stringify(JSON.parse(code), null, 2) + "\n";
        break;
      case "yaml":
        out = await formatYaml(code);
        break;
      case "fortran":
        out = await (await import("./cm-python-intel")).formatFortran(code);
        break;
      default:
        return null;
    }
    if (out === null) return null;
    // Keep the cell's own ending: formatters add a final newline the cell may not have had.
    if (!code.endsWith("\n") && out.endsWith("\n")) out = out.replace(/\n+$/, "");
    return out;
  } catch {
    return null;
  }
}
