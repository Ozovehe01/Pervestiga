// The user's other notes, for the Assistant to find and read (never to change): as the page's own
// client reads them, or the server's when the Assistant goes on after the page is left. Only ever
// the caller's notes (RLS).
import type { SupabaseClient } from "@supabase/supabase-js";
import { linkedIds, OTHER_NOTES_MAX, rankOtherNotes, type OtherNote, type OtherNoteRow } from "../notes/other-notes";
import type { Cell } from "../notes/schemas";
import { outcomeParam } from "../notes/outcome";
import { searchTerms } from "./search";

/** How long search by meaning may take before find_notes goes on with the word search alone. */
const MEANING_MS = 8_000;

const OTHER_COLUMNS = "id, title, outcome, updated_at, parent_id";

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message, { cause: res.error });
  return res.data as T;
}

export function otherNotesOf(db: SupabaseClient) {
  /**
   * The user's notes closest in meaning (the note-search Edge Function: gte-small embeddings in
   * pgvector, kept up to date as it goes), closest first. [] when it can't answer in time (offline, a
   * new account still being embedded): find_notes then uses the word search alone.
   */
  async function closeInMeaning(body: { query?: string; note: string }): Promise<string[]> {
    const ask = db
      .functions.invoke("note-search", { body })
      .then(({ data, error }) => (error ? [] : (((data as { matches?: { id: string }[] } | null)?.matches ?? []).map((m) => m.id))))
      .catch(() => [] as string[]);
    return Promise.race([ask, new Promise<string[]>((done) => setTimeout(() => done([]), MEANING_MS))]);
  }

  /** The rows of these notes (not in Recently Deleted). */
  async function otherRows(ids: readonly string[]): Promise<OtherNoteRow[]> {
    return ids.length ? (check(await db.from("notes").select(OTHER_COLUMNS).in("id", [...ids]).is("deleted_at", null)) as OtherNoteRow[]) : [];
  }

  /**
   * The user's other notes for find_notes (lib/notes/other-notes.ts orders them). With words: those
   * matching the words (the same search as the notes list) fused with those close in meaning. With no
   * words: the notes this one links to, its parent and children, those close in meaning to it, then
   * the most recently edited. Never Recently Deleted.
   */
  async function findOtherNotes(query: string, from: { id: string; parent_id: string | null; body: string }): Promise<OtherNote[]> {
    const terms = searchTerms(query);
    if (terms.length) {
      const [words, similar] = await Promise.all([
        db.rpc("search_notes", { terms, p_project: null, p_unfiled: false, p_outcome: outcomeParam("all") }).select(OTHER_COLUMNS).limit(OTHER_NOTES_MAX + 1),
        closeInMeaning({ query: query.trim(), note: from.id }),
      ]);
      const rows = check(words) as OtherNoteRow[];
      const extra = (await otherRows(similar.filter((id) => !rows.some((r) => r.id === id)))).map((r) => ({ ...r, matched: false }));
      return rankOtherNotes(from, [...rows, ...extra], true, OTHER_NOTES_MAX, similar);
    }
    const near = [...linkedIds(from.body), ...(from.parent_id ? [from.parent_id] : [])];
    const [close, children, recent, similar] = await Promise.all([
      otherRows(near),
      db.from("notes").select(OTHER_COLUMNS).eq("parent_id", from.id).is("deleted_at", null).order("updated_at", { ascending: false }).limit(OTHER_NOTES_MAX),
      db.from("notes").select(OTHER_COLUMNS).is("deleted_at", null).order("updated_at", { ascending: false }).limit(OTHER_NOTES_MAX + 1),
      closeInMeaning({ note: from.id }),
    ]);
    const rows = [...close, ...(check(children) as OtherNoteRow[]), ...(check(recent) as OtherNoteRow[])];
    const more = await otherRows(similar.filter((id) => !rows.some((r) => r.id === id)));
    return rankOtherNotes(from, [...rows, ...more], false, OTHER_NOTES_MAX, similar);
  }

  /** Another note as saved, for the Assistant to read (never to change); null when it's gone or deleted. */
  async function openOtherNote(id: string): Promise<{ title: string; body: string; cells: Cell[]; outcome: "success" | "failed" | null; parent_id: string | null } | null> {
    const row = check(await db.from("notes").select("title, notes, outcome, parent_id, deleted_at").eq("id", id).maybeSingle()) as { title: string; notes: string; outcome: "success" | "failed" | null; parent_id: string | null; deleted_at: string | null } | null;
    if (!row || row.deleted_at) return null;
    // Not fetchCells: that refreshes only a note whose cells are on screen.
    const cells = check(await db.from("cells").select("*").eq("note_id", id).order("position").order("created_at")) as Cell[];
    return { title: row.title, body: row.notes, cells, outcome: row.outcome, parent_id: row.parent_id };
  }

  return { find: findOtherNotes, open: openOtherNote };
}
