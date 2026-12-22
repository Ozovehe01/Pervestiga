// POST /api/share/copy — copies a shared note into the caller's own account (when its owner allows
// copies): copy_shared_note() makes the note and its cells; then each cell's figures and tables are
// copied from the shared note (readable only through the link) into the caller's own folder, so the
// copy shows what the original showed and stays theirs if the link is stopped. With { example: true } it
// copies the public sample note (lib/sample-note.ts) the same way. Answers the new note's id.
import { NextResponse } from "next/server";
import { z } from "zod";
import { MIME, OUTPUTS_BUCKET, outputDir, outputPath, savedOutputs, type SavedOutputs } from "@/lib/run/outputs";
import { linkStorage, visitorToken } from "@/lib/server/shared-note";
import { SHARE_TOKEN } from "@/lib/share/share";
import { SAMPLE_CELLS, SAMPLE_NOTE, SAMPLE_OUTPUT_URLS } from "@/lib/sample-note";
import { jsonError, readBody, requireSession, type Session } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Files bigger than this in all are left out of a copy (its text, code and printed output still come). */
const MAX_COPY_BYTES = 80 * 1024 * 1024;

const copied = z.object({ id: z.string().uuid(), cells: z.array(z.object({ id: z.string().uuid(), outputs: z.unknown().nullable().optional() })) });

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const input = await readBody(request, (v) => z.union([z.object({ example: z.literal(true) }), z.object({ token: z.string().regex(SHARE_TOKEN, "That link isn't valid") })]).safeParse(v));
  if (input instanceof NextResponse) return input;
  if ("example" in input) return copyExample(session, new URL(request.url).origin);

  const { data, error } = await session.db.rpc("copy_shared_note", { t: input.token });
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "P0002") return jsonError(404, "This note can’t be copied: its owner locked it, changed the link, or turned copying off.");
    console.error("copy_shared_note failed", error);
    return jsonError(500, "The note couldn’t be copied. Try again.");
  }
  const made = copied.parse(data);
  const from = linkStorage(input.token, await visitorToken(request)).from(OUTPUTS_BUCKET);
  await copyFiles(session, made.cells, async (_cell, source, name) => {
    const { data: blob, error: readError } = await from.download(outputPath(source.dir, name));
    if (readError || !blob) throw new Error(readError?.message ?? "missing file");
    return blob;
  });
  return NextResponse.json({ id: made.id });
}

/** The sample note, made in the caller's account: its text, cells with their notes and runs, and their files. */
async function copyExample(session: Session, origin: string): Promise<NextResponse> {
  const id = crypto.randomUUID();
  const from = session.db.from!;
  const day = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  const cells = SAMPLE_CELLS.map((c, position) => ({ id: crypto.randomUUID(), position, c }));
  const note = await from("notes").insert({ id, title: SAMPLE_NOTE.title, notes: `> Copied from the sample note on Pervestiga, ${day}.\n\n${SAMPLE_NOTE.notes}`, outcome: SAMPLE_NOTE.outcome });
  const made = note.error
    ? note
    : await from("cells").insert(
        cells.map(({ id: cellId, position, c }) => {
          const { outputs: _files, ...run } = c.last_run!;
          return { id: cellId, note_id: id, position, filename: c.filename, language: c.language, content: c.content, note_before: c.note_before, note_after: c.note_after, last_run: run };
        }),
      );
  if (made.error) {
    console.error("copying the sample note failed", made.error);
    if (!note.error) await from("notes").delete().eq("id", id);
    return jsonError(500, "The note couldn’t be copied. Try again.");
  }
  await copyFiles(session, cells.map(({ id: cellId, c }) => ({ id: cellId, outputs: c.last_run?.outputs })), async (i, _source, name) => {
    const res = await fetch(new URL(SAMPLE_OUTPUT_URLS[i]![name]!, origin));
    if (!res.ok) throw new Error(`sample file answered ${res.status}`);
    return res.blob();
  });
  return NextResponse.json({ id });
}

/** Copies each cell's figures and tables (read by `read`) into the caller's folder and puts them on the new cell's run. */
async function copyFiles(session: Session, cells: readonly { id: string; outputs?: unknown }[], read: (cell: number, source: SavedOutputs, name: string) => Promise<Blob>): Promise<void> {
  const to = session.db.storage!.from(OUTPUTS_BUCKET);
  let budget = MAX_COPY_BYTES;
  for (const [i, cell] of cells.entries()) {
    const parsed = savedOutputs.safeParse(cell.outputs);
    if (!parsed.success) continue;
    const source: SavedOutputs = parsed.data;
    try {
      const dir = outputDir(session.userId, cell.id, crypto.randomUUID());
      const names = source.items.flatMap((i) => Object.values(i.files) as string[]);
      for (const name of names) {
        const blob = await read(i, source, name);
        budget -= blob.size;
        if (budget < 0) throw new Error("copy too large");
        const ext = name.slice(name.lastIndexOf(".") + 1);
        const { error: writeError } = await to.upload(outputPath(dir, name), blob, { contentType: MIME[ext] ?? "application/octet-stream", upsert: false });
        if (writeError) throw new Error(writeError.message);
      }
      const { data: row } = await session.db.from!("cells").select("last_run").eq("id", cell.id).single();
      const lastRun = (row as { last_run: Record<string, unknown> | null } | null)?.last_run;
      if (lastRun) await session.db.from!("cells").update({ last_run: { ...lastRun, outputs: { ...source, dir } } }).eq("id", cell.id);
    } catch (e) {
      // The copy keeps its text, code and printed output; only this cell's figures are left out.
      console.error("copying a shared cell's files failed", e);
    }
  }
}
