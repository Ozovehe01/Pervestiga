import { ANDROID_APK_URL } from "@/config/app";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotePreview } from "@/components/notes/note-preview";
import { highlightSpans } from "@/components/code/static-code";
import { FOLD_LINES, lineCount } from "@/lib/code/code-fold";
import { codeHash } from "@/lib/run/last-run";
import { outputLabel } from "@/lib/run/outputs";
import { SAMPLE_CELL_IDS, SAMPLE_NOTE, SAMPLE_OUTPUT_URLS, SAMPLE_OUTPUTS_BASE, SAMPLE_CELLS, SAMPLE_USED_GPU } from "./fixtures/sample-note";
import recorded from "@/lib/tour/spirals.json";
import { lastRun } from "@/lib/notes/schemas";

const outputs = SAMPLE_CELLS.map((s, cell) => ({ urls: SAMPLE_OUTPUT_URLS[cell]!, hrefs: s.last_run!.outputs!.items.map((_, i) => `/out/${cell}/${i}`) }));
const html = renderToStaticMarkup(<NotePreview note={SAMPLE_NOTE} cells={SAMPLE_CELLS} outputs={outputs} />);
const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
const tour = readFileSync(new URL("../src/components/app/tour.tsx", import.meta.url), "utf8");
const [balls, digits] = SAMPLE_CELLS;

describe("a note shown read-only", () => {
  it("renders the title, outcome, body as markdown, both cells' code, notes and saved runs", () => {
    expect(html).toContain(SAMPLE_NOTE.title);
    expect(html).toContain(">Outcome<");
    expect(html).toContain(">Successful<");
    expect(html).toContain('<div class="prose-notes"><p><strong>Question</strong>');
    for (const [i, s] of SAMPLE_CELLS.entries()) {
      expect(html).toContain(`>${s.filename}<`);
      expect(html).toContain(`aria-label="Code ${i + 1}"`);
      expect(html).toContain(`aria-label="Note before run, ${s.filename}"`);
      expect(html).toContain(`aria-label="Note after run, ${s.filename}"`);
      // What it printed, laid out: every word of it is there.
      for (const word of s.last_run!.stdout.match(/[A-Za-z]{3,}/g) ?? []) expect(html).toContain(word);
    }
    expect(html).toContain('style="color:var(--hl-keyword)">import<'); // highlighted with the editor's colours
    expect(html).not.toContain("[Pervestiga]"); // the app's notes about the machine it ran on then aren't shown
    expect(html).not.toMatch(/Server ready|chosen automatically/);
  });

  it("shows each cell's tables and figures, each opening on its own page", () => {
    expect(balls!.last_run!.outputs!.items.map((i) => i.kind)).toEqual(["table", "table", "image"]);
    expect(digits!.last_run!.outputs!.items.map((i) => i.kind)).toEqual(["table", "table", "image", "image"]);
    expect(html).toContain('src="/sample-outputs/digits/3.png"');
    expect(html).toContain(">4-layer convolutional<"); // a table row
    for (const [cell, o] of outputs.entries())
      for (const [i, h] of o.hrefs.entries()) {
        const item = SAMPLE_CELLS[cell]!.last_run!.outputs!.items[i]!;
        expect(html).toMatch(new RegExp(`<a aria-label="Open ${outputLabel(item)} ${i + 1}"[^>]*href="${h}"`));
      }
  });

  it("marks the parts the tour points at", () => {
    for (const part of ["question", "before", "code", "run", "outputs", "after"]) expect(html).toContain(`data-part="${part}"`);
    for (const cell of SAMPLE_CELLS.keys()) expect(html).toContain(`data-cell="${cell}"`);
    expect(html).toContain('data-part="outcome"');
  });

  it("the landing's tour is the app's own parts and a real experiment: no pictures", () => {
    expect(page).not.toMatch(/\.(webp|png|jpe?g)|next\/image/);
    expect(page).toContain("<Tour code={");
    expect(existsSync(new URL("../public/showcase", import.meta.url))).toBe(false);
    for (const part of ["PlanList", "TerminalBlock", "AttemptRow", "RefereeReview"]) expect(tour).toContain(`<${part}`);
    expect(tour).toContain("prefers-reduced-motion: reduce");
    // The scores in the text are the recorded ones, and each is what the file printed.
    const said = [...tour.matchAll(/score: (0\.\d+)/g)].map((m) => Number(m[1]));
    expect(said).toEqual(recorded.attempts.map((a) => a.accuracy));
    for (const a of recorded.attempts) {
      expect(a.said).toBe(`right on ${(a.accuracy * 100).toFixed(1)}% of 1,000 new points`);
      for (const f of a.fields) expect(f).toMatch(new RegExp(`^[0-9a-f]{${recorded.grid ** 2}}$`));
    }
    expect(recorded.attempts.at(-1)!.fields).toHaveLength(recorded.snaps.length);
    expect(tour).toContain(recorded.attempts[0]!.said);
    expect(readFileSync(new URL("../scripts/tour/train.py", import.meta.url), "utf8")).toContain("\nsizes, lr = [32, 32, 32], 0.01");
    expect(SAMPLE_USED_GPU).toEqual([false, true]);
  });

  it("the front page downloads the newest Android build in one tap; /android has it too, with how to install it", () => {
    const android = readFileSync(new URL("../src/app/android/page.tsx", import.meta.url), "utf8");
    expect(page).toMatch(/<nav aria-label="Account"[\s\S]*href=\{ANDROID_APK_URL\} download[\s\S]*<\/nav>/);
    expect(page).toContain('href="/android"');
    expect(ANDROID_APK_URL).toBe("https://github.com/Ozovehe01/pervestiga-android/releases/latest/download/pervestiga.apk");
    for (const url of ["ANDROID_APK_URL", "ANDROID_APK_32_URL"]) expect(android).toContain(`href={${url}} download`);
    expect(readFileSync(new URL("../src/middleware.ts", import.meta.url), "utf8")).toMatch(/OPEN_PATHS = .*"\/android"/); // open signed out
  });

  it("folds long code to 12 lines with a toggle (the code block's shared frame)", () => {
    for (const s of SAMPLE_CELLS) {
      expect(lineCount(s.content)).toBeGreaterThan(FOLD_LINES);
      expect(html).toContain(`>Show all ${lineCount(s.content)} lines<`);
    }
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("whitespace-pre ");
  });

  it("has nothing editable and no actions but Copy, the fold toggle and As printed on each cell", () => {
    expect(html).not.toMatch(/<(textarea|input|select)\b/);
    expect(html.match(/<button\b/g)).toHaveLength(SAMPLE_CELLS.length * 3);
    for (const c of SAMPLE_CELLS) expect(html).toContain(`aria-label="Copy the code of ${c.filename}"`);
    expect(html).not.toMatch(/contenteditable/i);
    expect(html).not.toMatch(/>(Run|Stop|Clear|Remove|Download run)</);
  });

  it("uses the note screen's own pieces (no second copy of the markup)", () => {
    const read = (f: string) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), "utf8");
    for (const piece of ["NOTE_TITLE_CLASS", "NOTE_META_ROW_CLASS", "RenderedBody", "CellHeader", "RunOutput", "RunOutputs"]) expect(read("notes/note-preview.tsx")).toContain(piece);
    for (const piece of ["NOTE_TITLE_CLASS", "<RenderedBody"]) expect(read("notes/note-view.tsx")).toContain(piece);
    for (const piece of ["<CellHeader", "<RunOutputs", "<FoldedCode"]) expect(read("code/cell-block.tsx")).toContain(piece);
    expect(read("notes/note-preview.tsx")).toContain("<FoldedCode");
    expect(read("outputs/output-viewer.tsx")).toContain("<OutputView");
  });

  it("imports nothing that talks to the network", () => {
    const files = ["notes/note-preview.tsx", "code/static-code.tsx", "notes/note-parts.tsx", "outputs/run-outputs.tsx", "outputs/output-view.tsx", "code/folded-code.tsx", "app/tour.tsx", "app/net-figure.tsx"].map((f) => `../src/components/${f}`);
    for (const f of files)
      expect(readFileSync(new URL(f, import.meta.url), "utf8"), f).not.toMatch(/supabase|lib\/data|output-store|server-client|runner/);
  });

  it("stores valid saved runs of the code shown, with no account paths", () => {
    for (const s of SAMPLE_CELLS) {
      expect(lastRun.safeParse(s.last_run).success).toBe(true);
      expect(s.last_run!.code_hash).toBe(codeHash(s.content));
      expect(s.last_run!.where).toBe("server");
      expect(s.last_run!.outputs!.dir).toMatch(/^0{8}-0{4}-0{4}-0{4}-0{12}\//); // a placeholder, not the account's folder
    }
    expect(readFileSync(new URL("./fixtures/sample-run.json", import.meta.url), "utf8")).not.toMatch(/53c7818c|(^|[\s"'(<])[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}(?![\w(])/i); // no account id, no email (decorators aren't)
  });

  it("has every output file, unchanged since it was copied (SHA256SUMS)", () => {
    const sums = readFileSync(new URL("./fixtures/sample-outputs/SHA256SUMS", import.meta.url), "utf8").trim().split("\n");
    const listed = new Map(sums.map((l) => l.split("  ").reverse() as [string, string]));
    const served: string[] = [];
    for (const [cell, urls] of SAMPLE_OUTPUT_URLS.entries())
      for (const [name, url] of Object.entries(urls)) {
        expect(url).toBe(`${SAMPLE_OUTPUTS_BASE}/${SAMPLE_CELL_IDS[cell]}/${name}`);
        const path = new URL(`./fixtures${url}`, import.meta.url);
        expect(existsSync(path), url).toBe(true);
        served.push(`${SAMPLE_CELL_IDS[cell]}/${name}`);
        expect(createHash("sha256").update(readFileSync(path)).digest("hex"), url).toBe(listed.get(`${SAMPLE_CELL_IDS[cell]}/${name}`));
      }
    expect(served.sort()).toEqual([...listed.keys()].sort());
  });
});

describe("highlightSpans", () => {
  it("keeps the code text exactly", () => {
    expect(highlightSpans(digits!.content, "python").map((s) => s.text).join("")).toBe(digits!.content);
  });
  it("renders unknown languages as plain text", () => {
    expect(highlightSpans("a b", "text")).toEqual([{ text: "a b" }]);
  });
});
