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
import { SAMPLE_CELL_IDS, SAMPLE_NOTE, SAMPLE_OUTPUT_URLS, SAMPLE_OUTPUTS_BASE, SAMPLE_CELLS } from "./fixtures/sample-note";
import { lastRun } from "@/lib/notes/schemas";

const outputs = SAMPLE_CELLS.map((s, cell) => ({ urls: SAMPLE_OUTPUT_URLS[cell]!, hrefs: s.last_run!.outputs!.items.map((_, i) => `/out/${cell}/${i}`) }));
const html = renderToStaticMarkup(<NotePreview note={SAMPLE_NOTE} cells={SAMPLE_CELLS} outputs={outputs} />);
const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");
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
    expect(html).toMatch(/style="color:var\(--hl-keyword\);font-weight:700">import</); // highlighted with the editor's colours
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

  it("marks each of its parts", () => {
    for (const part of ["question", "before", "code", "run", "outputs", "after"]) expect(html).toContain(`data-part="${part}"`);
    for (const cell of SAMPLE_CELLS.keys()) expect(html).toContain(`data-cell="${cell}"`);
    expect(html).toContain('data-part="outcome"');
  });

  it("the front page shows the app itself, light and dark, whole and for a phone, and each picture is the size it says", () => {
    const said = [...page.matchAll(/width=\{(\d+)\}\s+height=\{(\d+)\}/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(said).toHaveLength(2);
    for (const theme of ["light", "dark"])
      for (const [i, end] of ["-phone", ""].entries()) {
        // A WebP's first frame says its size: 14 bits each, after the VP8 start code.
        const b = readFileSync(new URL(`../public/app/note-${theme}${end}.webp`, import.meta.url));
        expect(b.toString("latin1", 12, 16)).toBe("VP8 ");
        expect([b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff], `${theme}${end}`).toEqual(said[i]);
        expect(b.length).toBeLessThan(200_000);
      }
  });

  it("the front page downloads the newest build of either app in one tap; /android has it too, with how to install it", () => {
    const android = readFileSync(new URL("../src/app/android/page.tsx", import.meta.url), "utf8");
    for (const url of ["ANDROID_APK_URL", "WINDOWS_URL"]) expect(page).toContain(`href={${url}} download`);
    for (const p of ["/android", "/windows"]) expect(page).toContain(`page: "${p}"`);
    expect(ANDROID_APK_URL).toBe("https://github.com/Ozovehe01/pervestiga-android/releases/latest/download/pervestiga.apk");
    for (const url of ["ANDROID_APK_URL", "ANDROID_APK_32_URL"]) expect(android).toContain(`href={${url}} download`);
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

  it("imports nothing that talks to the network", () => {
    const files = ["notes/note-preview.tsx", "code/static-code.tsx", "notes/note-parts.tsx", "outputs/run-outputs.tsx", "outputs/output-view.tsx", "code/folded-code.tsx"].map((f) => `../src/components/${f}`);
    for (const f of files)
      expect(readFileSync(new URL(f, import.meta.url), "utf8"), f).not.toMatch(/supabase|lib\/data|lib\/server/);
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
