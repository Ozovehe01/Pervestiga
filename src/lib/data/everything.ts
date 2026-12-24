"use client";
// Everything in someone's account, taken out as one zip, for people who kept notes on the website: a
// folder for each note (note.md with its figures and tables in files/, and note.ipynb with the
// outputs in it) and the Data library in data/. Read a note at a time, as the signed-in person.
import { noteFolders } from "../files/everything";
import { markdownFiles, toNotebook, type ExportNote } from "../files/note-export";
import { zipper } from "../files/zip";
import type { Cell, Note, Project } from "../notes/schemas";
import { DATA_BUCKET } from "../run/datasets-match";
import { OUTPUTS_BUCKET, outputPath } from "../run/outputs";
import { displayTitle } from "../ui/format";
import { allRows } from "../web/pages";
import { supabase } from "./supabase/client";

type NoteRow = Pick<Note, "id" | "title" | "project_id">;
interface Kept {
  me: string;
  projects: Project[];
  notes: NoteRow[];
  data: string[];
}

/** What there is to take: the notes (not those in Recently deleted) and the data files' names. */
export async function listEverything(): Promise<Kept> {
  const { data: auth } = await supabase().auth.getSession();
  const me = auth.session?.user.id;
  if (!me) throw Object.assign(new Error("no session"), { status: 401 });
  const [projects, notes, files] = await Promise.all([
    allRows<Project>((from, to) => supabase().from("projects").select("id, name").order("name").order("id").range(from, to)),
    allRows<NoteRow>((from, to) => supabase().from("notes").select("id, title, project_id").is("deleted_at", null).order("created_at").order("id").range(from, to)),
    supabase().storage.from(DATA_BUCKET).list(me, { limit: 1000, sortBy: { column: "name", order: "asc" } }),
  ]);
  if (files.error) throw new Error(files.error.message, { cause: files.error });
  return { me, projects, notes, data: (files.data ?? []).map((f) => f.name).filter((n) => n && !n.startsWith(".")) };
}

/** A stored file; null when there is none any more. Anything else that stops it (the connection) is an error: nothing is left out unsaid. */
async function stored(bucket: string, path: string): Promise<Uint8Array | null> {
  for (let left = 2; ; left--) {
    const { data, error } = await supabase().storage.from(bucket).download(path);
    if (data) return new Uint8Array(await data.arrayBuffer());
    if ((error as { statusCode?: string } | null)?.statusCode === "404") return null; // Storage's own code: the HTTP one is 400
    if (left === 0) throw new Error(error?.message ?? "a file came back empty", { cause: error ?? undefined });
  }
}

async function readNote(row: NoteRow, lost: string[]): Promise<ExportNote> {
  const [{ data: note, error }, cells] = await Promise.all([
    supabase().from("notes").select("title, notes, outcome").eq("id", row.id).single(),
    allRows<Cell>((from, to) => supabase().from("cells").select("*").eq("note_id", row.id).order("position").order("created_at").order("id").range(from, to)),
  ]);
  if (error) throw new Error(error.message, { cause: error });
  const n = note as Pick<Note, "title" | "notes" | "outcome">;
  return {
    title: displayTitle(n.title),
    body: n.notes,
    outcome: n.outcome,
    exportedAt: new Date().toISOString(),
    cells: await Promise.all(
      cells.map(async (c) => {
        const o = c.last_run?.outputs;
        const names = o ? o.items.flatMap((i) => Object.entries(i.files).filter(([k]) => k !== "mpl" && k !== "strip").map(([, name]) => name as string)) : [];
        const files: Record<string, Uint8Array> = {};
        await Promise.all(
          names.map(async (name) => {
            const bytes = await stored(OUTPUTS_BUCKET, outputPath(o!.dir, name));
            if (bytes) files[name] = bytes;
            else lost.push(`${displayTitle(n.title)}: ${name}`);
          }),
        );
        return { filename: c.filename, language: c.language, code: c.content, noteBefore: c.note_before, noteAfter: c.note_after, run: c.last_run, files };
      }),
    ),
  };
}

/** The whole account as one zip. `lost`: files the account names that are no longer stored. */
export async function takeEverything(all: Kept, onProgress: (done: number, of: number) => void): Promise<{ zip: Blob; lost: string[] }> {
  const z = zipper();
  const parts: Blob[] = [];
  const lost: string[] = [];
  const put = (name: string, data: Uint8Array) => parts.push(new Blob(z.add(name, data) as BlobPart[])); // a Blob may live on disk
  const folders = noteFolders(all.notes.map((n) => ({ ...n, title: displayTitle(n.title) })), all.projects);
  const of = all.notes.length + all.data.length;
  let done = 0;
  onProgress(done, of);
  for (const row of all.notes) {
    const note = await readNote(row, lost);
    const folder = folders.get(row.id)!;
    for (const f of markdownFiles(note)) put(`${folder}/${f.name}`, f.data);
    put(`${folder}/note.ipynb`, new TextEncoder().encode(toNotebook(note)));
    onProgress(++done, of);
  }
  for (const name of all.data) {
    const bytes = await stored(DATA_BUCKET, `${all.me}/${name}`);
    if (bytes) put(`data/${name}`, bytes);
    else lost.push(name);
    onProgress(++done, of);
  }
  return { zip: new Blob([...parts, ...(z.end() as BlobPart[])], { type: "application/zip" }), lost };
}
