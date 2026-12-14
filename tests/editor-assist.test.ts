import { describe, expect, it, vi } from "vitest";
import { writeLineByLine } from "@/lib/code/write-lines";
import { apiDoc, apiFor, snippetsFor } from "@/lib/code/lang-api";
import { canFormat } from "@/lib/code/format";
import { LANGUAGES } from "@/lib/code/languages";
import { CODE_STYLE_RULE, agentRules } from "@/lib/ai/agent";

describe("writeLineByLine (the Assistant's code, written into the editor)", () => {
  it("writes the new code one line at a time and ends on the whole code", async () => {
    vi.useFakeTimers();
    const shown: string[] = [];
    const done = writeLineByLine("", "a = 1\nb = 2\nprint(a + b)", (c) => shown.push(c));
    await vi.runAllTimersAsync();
    await done;
    vi.useRealTimers();
    expect(shown).toEqual(["a = 1", "a = 1\nb = 2", "a = 1\nb = 2\nprint(a + b)", "a = 1\nb = 2\nprint(a + b)"]);
  });

  it("keeps the lines an edit leaves alone and writes only the rest", async () => {
    vi.useFakeTimers();
    const shown: string[] = [];
    const done = writeLineByLine("import os\nx = 1\ny = 2", "import os\nx = 10\ny = 2", (c) => shown.push(c));
    await vi.runAllTimersAsync();
    await done;
    vi.useRealTimers();
    expect(shown[0]).toBe("import os\nx = 10");
    expect(shown.at(-1)).toBe("import os\nx = 10\ny = 2");
  });

  it("shows the same code at once", async () => {
    const shown: string[] = [];
    await writeLineByLine("x", "x", (c) => shown.push(c));
    expect(shown).toEqual(["x"]);
  });
});

describe("language knowledge for the editor", () => {
  it("has functions with signatures and docs for the scientific languages", () => {
    for (const id of ["r", "julia", "matlab", "c", "cpp", "fortran", "bash", "sql"]) {
      const api = apiFor(id);
      expect(api.length, id).toBeGreaterThan(20);
      for (const e of api) {
        expect(e.name, `${id}: ${e.signature}`).toMatch(/\S/);
        expect(e.doc, `${id}: ${e.signature}`).toMatch(/\S/);
      }
    }
    expect(apiDoc("r", "mean")?.signature).toBe("mean(x, na.rm = FALSE)");
    expect(apiDoc("cpp", "std::sort")?.doc).toMatch(/Sort/);
    expect(apiDoc("sql", "count")?.name).toBe("COUNT");
  });

  it("has snippets for every programming language in the picker", () => {
    for (const id of ["python", "r", "julia", "matlab", "c", "cpp", "fortran", "bash", "sql"]) expect(snippetsFor(id).length, id).toBeGreaterThan(3);
  });

  it("knows which languages it can format", () => {
    expect(LANGUAGES.filter((l) => canFormat(l.id)).map((l) => l.id).sort()).toEqual(["bash", "c", "cpp", "fortran", "json", "python", "sql", "yaml"]);
  });
});

describe("the Assistant writes code as the editor does", () => {
  it("has the code style rule in its instructions", () => {
    expect(CODE_STYLE_RULE).toMatch(/one statement per line/);
    expect(agentRules("python")).toContain(CODE_STYLE_RULE);
  });
});
