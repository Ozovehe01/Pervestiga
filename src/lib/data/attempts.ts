"use client";
// What the experiment tree shows of each note in a family: its text (for the change it tries), its
// code, and what its runs logged. Read together when the tree shows.
import useSWR from "swr";
import type { Logged } from "../run/outputs";
import { supabase } from "./supabase/client";

/** The most notes a tree shows. */
export const FAMILY_SHOWN = 60;

export type AttemptFacts = {
  bodies: Map<string, string>;
  cells: Map<string, { content: string }[]>;
  runs: { noteId: string; ranAt: string; outcome: string; logged: Logged }[];
};

async function readFacts(ids: string[]): Promise<AttemptFacts> {
  const [notes, cells, runs] = await Promise.all([
    supabase().from("notes").select("id, notes").in("id", ids),
    supabase().from("cells").select("note_id, content").in("note_id", ids).order("position").order("created_at").limit(1000),
    supabase().from("experiment_runs").select("note_id, ran_at, outcome, logged").in("note_id", ids).order("ran_at", { ascending: false }).limit(1000),
  ]);
  const error = notes.error ?? cells.error ?? runs.error;
  if (error) throw new Error(error.message, { cause: error });
  const byNote = new Map<string, { content: string }[]>();
  for (const c of cells.data as { note_id: string; content: string }[]) byNote.set(c.note_id, [...(byNote.get(c.note_id) ?? []), { content: c.content }]);
  return {
    bodies: new Map((notes.data as { id: string; notes: string }[]).map((n) => [n.id, n.notes])),
    cells: byNote,
    runs: (runs.data as { note_id: string; ran_at: string; outcome: string; logged: Logged }[]).map((r) => ({ noteId: r.note_id, ranAt: r.ran_at, outcome: r.outcome, logged: r.logged })),
  };
}

/** Reads the family's facts; nothing is read for a note with no attempts. */
export const useAttemptFacts = (ids: string[]) => useSWR(ids.length > 1 ? ["attempt-facts", ...ids] : null, () => readFacts(ids));
