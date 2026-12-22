"use client";
// The Assistant's request, kept for the server to go on with once the page is left (supabase/
// migrations/20261222010000_assistant_jobs.sql, lib/server/agent-away.ts). The page writes where it
// stands after every step; leaving, it hands the request over; coming back, it watches it or claims
// it back. Without the table, or offline, the request still works as before: on this page, picked up
// again on this device.
import { AWAY, jobState, type AgentJob, type JobState } from "../ai/agent-job";
import type { AgentState } from "../ai/agent";
import { supabase } from "./supabase/client";

const table = () => supabase().from("assistant_jobs");

/** The most a kept state may be (the database takes 4 MB): a bigger one isn't handed over. */
const MAX_STATE = 3_500_000;
/** A fresh sign-in is asked for when less than this is left of it, so the server has time to work after the page is gone. */
const TOKEN_LEFT_MS = 45 * 60_000;

/** Keeps one request as the page works on it: one write at a time, the newest state wins. */
export class JobKeeper {
  readonly holder: string;
  /** The server can go on with it from here. */
  stored = false;
  private off = false;
  private next: JobState | null = null;
  private writing: Promise<void> | null = null;

  /** `claimed`: the holder a claim gave (the row is there); without it, the first write makes the row. */
  constructor(private readonly noteId: string, private readonly onStored: () => void, private readonly onLost: () => void, claimed?: string) {
    this.holder = claimed ?? crypto.randomUUID();
    this.stored = !!claimed;
  }

  keep(state: JobState): void {
    if (this.off) return;
    this.next = structuredClone(state);
    this.writing ??= this.write().finally(() => (this.writing = null));
  }

  private async write(): Promise<void> {
    while (this.next && !this.off) {
      const state = this.next;
      this.next = null;
      if (JSON.stringify(state).length > MAX_STATE) continue;
      try {
        if (!this.stored) {
          await freshSession();
          const { error } = await table().upsert({ note_id: this.noteId, holder: this.holder, driver: "page", status: "working", state, shown: null, lease: null, updated_at: new Date().toISOString() });
          if (error) return void (this.off = true); // no table yet, or the note is gone: kept on this device only
          this.stored = true;
          this.onStored();
        } else {
          const { data, error } = await table().update({ state, updated_at: new Date().toISOString() }).match({ note_id: this.noteId, holder: this.holder }).select("note_id").maybeSingle();
          if (!error && !data) {
            this.off = true;
            this.stored = false;
            this.onLost();
            return;
          }
          void freshSession();
        }
      } catch {
        // Offline: the next step tries again.
      }
    }
  }

  /** The page is leaving: the server goes on. `gone`: the page is closing now, with no time to finish a write. True when it was handed over. */
  leave(gone: boolean): boolean {
    if (!this.stored || this.off) return false;
    const send = () => void fetch("/api/agent/away", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ noteId: this.noteId, holder: this.holder }) }).catch(() => {});
    if (gone || !this.writing) {
      this.off = true;
      send();
    } else void this.writing.then(() => ((this.off = true), send()));
    return true;
  }

  /** The request ended here. */
  async end(): Promise<void> {
    this.off = true;
    await this.writing;
    if (this.stored) await table().delete().match({ note_id: this.noteId, holder: this.holder }).then(() => {}, () => {});
  }
}

async function freshSession(): Promise<void> {
  const auth = supabase().auth;
  const { data } = await auth.getSession();
  const until = data.session?.expires_at;
  if (until && until * 1000 - Date.now() < TOKEN_LEFT_MS && until * 1000 - Date.now() < (data.session!.expires_in ?? 0) * 750) await auth.refreshSession();
}

type Row = { note_id: string; holder: string; driver: AgentJob["driver"]; status: AgentJob["status"]; state?: unknown; shown: AgentState | null; lease: string | null };
const COLUMNS = "note_id, holder, driver, status, shown, lease";
const toJob = (r: Row): Omit<AgentJob, "state"> => ({ noteId: r.note_id, holder: r.holder, driver: r.driver, status: r.status, shown: r.shown, lease: r.lease });

/** The note's request as it stands (without its state): null when there is none; throws when that can't be told. */
export async function readJob(noteId: string): Promise<Omit<AgentJob, "state"> | null> {
  const { data, error } = await table().select(COLUMNS).eq("note_id", noteId).maybeSingle();
  if (error) throw new Error(error.message, { cause: error });
  return data ? toJob(data as Row) : null;
}

/** What was asked, when, and how, of the request the server is at (to show it). */
export async function readJobState(noteId: string): Promise<JobState | null> {
  const { data } = await table().select("state").eq("note_id", noteId).maybeSingle();
  return jobState((data as { state: unknown } | null)?.state);
}

/** Takes the request back from `holder` to go on with it here; null when someone else has it by now. */
export async function claimJob(noteId: string, from: string): Promise<{ holder: string; state: JobState } | null> {
  const holder = crypto.randomUUID();
  const { data, error } = await table().update({ holder, driver: "page", status: "working", lease: null }).match({ note_id: noteId, holder: from }).select("state").maybeSingle();
  if (error) throw new Error(error.message, { cause: error });
  const state = jobState((data as { state: unknown } | null)?.state);
  return state ? { holder, state } : null;
}

/** Stop, for a request the server is at: it ends within seconds, keeping what it did with its Undo. */
export async function stopJob(noteId: string): Promise<void> {
  const { error } = await table().update({ status: "stopping" }).eq("note_id", noteId).eq("driver", "server").eq("status", "working");
  if (error) throw new Error(error.message, { cause: error });
}

export const WATCH_MS = Math.round(AWAY.beatMs * 0.75);
