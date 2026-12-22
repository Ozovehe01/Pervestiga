import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RunOutput } from "@/components/outputs/run-output";
import { OUTPUT_RULE } from "@/lib/ai/agent";
import { laidOut, layoutPrinted, readable, sortMessages, type PrintedBlock } from "@/lib/run/printed";
import type { RunResult } from "@/lib/run/types";

const samples = JSON.parse(readFileSync(new URL("./printed-samples.json", import.meta.url), "utf8")) as Record<string, { out: string; err: string }>;
const of = (name: string) => layoutPrinted(samples[name]!.out);
const tables = (blocks: PrintedBlock[]) => blocks.filter((b) => b.kind === "table");
const words = (s: string) => s.match(/[A-Za-z]{2,}|\d+/g) ?? [];

describe("layoutPrinted", () => {
  it("loses nothing: every word printed is still there, apart from type lines and digits rounded away", () => {
    for (const [name, { out }] of Object.entries(samples)) {
      const shown = new Set(words(JSON.stringify(layoutPrinted(out)).replace(/\\n/g, " ")));
      const typed = out
        .replace(/\u001b\[\d+m/g, "")
        .replace(/\bnp\.\w+(?=\()/g, "")
        .replace(/^.*\bdtype: \S+$/gm, "")
        .replace(/│ \w+ +┆ \w+ +│\n╞/g, "")
        .replace(/\.\d{7,}/g, "");
      // A Series' own name is its column's; rows only counted from 0 lose the count.
      const lost = words(typed).filter((w) => !shown.has(w) && !/^\d{1,2}$/.test(w));
      expect(lost, name).toEqual([]);
    }
  });

  it("reads printed DataFrames, names with spaces included", () => {
    const [zones] = tables(of("demo T06_2"));
    expect(zones).toMatchObject({ columns: ["pu_zone", "pu_borough", "trips"], numeric: [false, false, true] });
    expect(zones!.rows[1]).toEqual(["Upper East Side South", "Manhattan", "140139"]);
    const adult = of("demo T02_0");
    expect(adult[0]).toEqual({ kind: "pairs", rows: [["Size", "48842 rows × 16 columns"]] });
    expect(tables(adult)[0]!.columns).toHaveLength(16);
  });

  it("puts a frame printed in parts back together", () => {
    expect(of("wide frame")[0]).toMatchObject({ columns: ["alpha", "beta", "gamma"], rows: [["1", "2.5", "9"], ["3", "4.5", "8"]] });
  });

  it("makes a table of lines that repeat, a column for each name", () => {
    expect(of("log")).toEqual([
      { kind: "table", columns: ["Epoch", "loss", "acc"], rows: [["1/3", "0.693147", "0.5"], ["2/3", "0.41", "0.8"], ["3/3", "0.22", "0.93"]], index: 0, numeric: [false, true, true] },
      { kind: "pairs", rows: [["Best accuracy", "0.93"]] },
    ]);
  });

  it("reads tables drawn with lines, matrices and dictionaries", () => {
    expect(tables(of("polars"))[0]).toMatchObject({ columns: ["name", "score"], rows: [["ada", "0.91"], ["bo", "0.88"]] });
    expect(of("markdown")).toMatchObject([{ kind: "heading", text: "Results" }, { columns: ["model", "acc"] }]);
    expect(tables(of("matrix"))[0]!.rows).toEqual([["50", "3"], ["2", "45"]]);
    expect(tables(of("colours"))[0]!.rows).toEqual([["a", "0.123457"], ["b", "3"]]);
  });

  it("labels questions and answers, and keeps an answer's own headings in it", () => {
    const talk = of("demo T10_4").filter((b) => b.kind === "passage");
    expect(new Set(talk.map((b) => b.label))).toEqual(new Set(["BASE", "TUNED", "REFERENCE"]));
  });

  it("leaves prose, code and trees as they were", () => {
    expect(of("prose")).toEqual([{ kind: "text", text: "Hello, world!\nThe quick brown fox jumps over the lazy dog." }]);
    expect(of("code").every((b) => b.kind === "pre")).toBe(true);
    expect(laidOut(of("prose")) || laidOut(of("code")) || laidOut(of("one line")) || laidOut(of("empty"))).toBe(false);
  });

  it("rounds only long tails of digits", () => {
    expect(readable("0.8266666666666667 12.5 3.0000000000004 192.168.1.10 1e-9 id 12345678901234")).toBe("0.826667 12.5 3 192.168.1.10 1e-9 id 12345678901234");
  });

  it("stays quick on long and awkward output", () => {
    const n = 5000;
    const rows = (f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join("\n");
    const started = performance.now();
    for (const s of [rows((i) => `foo bar baz a b c d e ${i}`), rows((i) => `| ${i} | x`), rows((i) => String(i).padStart(8)), rows((i) => `name${i + 10000}   word`), "-".repeat(60000) + "x", "a=".repeat(30000)]) layoutPrinted(s.slice(0, 65536));
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("sortMessages", () => {
  it("keeps Pervestiga's own lines, and each library message once", () => {
    expect(sortMessages(samples.log!.err)).toEqual({
      ours: ["Ran on a T4 GPU."],
      others: [{ text: "100%|██████████| 10/10 [00:01<00:00]", times: 1 }, { text: "x.py:3: UserWarning: old\n  f(1)", times: 2 }],
      lines: 5,
    });
  });
});

describe("RunOutput", () => {
  const show = (out: string, err = "", error?: string, running = false) =>
    renderToStaticMarkup(
      <RunOutput
        chunks={[{ stream: "stdout" as const, text: out }, ...(err ? [{ stream: "stderr" as const, text: err }] : [])]}
        status=""
        running={running}
        result={{ outcome: error ? "error" : "ok", ms: 1000, ...(error ? { error: { text: error, line: null } } : {}) } as RunResult}
      />,
    );

  it("shows tables and labelled values, with the plain text one tap away", () => {
    const html = show(samples.log!.out, samples.log!.err);
    expect(html).toContain("<th scope=\"col\"");
    expect(html).toContain("As printed");
    expect(html).toContain("2 messages from the libraries");
    expect(html).not.toContain("<details open");
    expect(show("Hello\n")).not.toContain("As printed");
  });

  it("opens the messages when the run failed, and shows the text as it comes while running", () => {
    expect(show("a\n", "careful\n", "ValueError: no")).toMatch(/<details open="">[\s\S]*ValueError: no/);
    expect(show("loss: 1\n", "", undefined, true)).not.toContain("<dl");
  });
});

it("the Assistant is told to print results people can read", () => {
  expect(OUTPUT_RULE).toContain('"name: value"');
  expect(OUTPUT_RULE).toContain("display(df.round(3))");
});
