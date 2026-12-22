"use client";
// The exact code of every run (supabase/migrations/20261222000000_run_code.sql): kept as a run
// starts, once per different code, so any result can be traced to what made it and put back.
import { codeHash } from "../run/last-run";
import { supabase } from "./supabase/client";

/** One code a cell ran: when it last did, and how many times. */
export type RanCode = { hash: string; lastRanAt: string; runs: number };

/** Keeps the code a run is starting with. Never throws: a run must not wait on it or fail for it. */
export async function keepRunCode(cellId: string, code: string): Promise<void> {
  if (!code.trim()) return;
  try {
    const { error } = await supabase().rpc("keep_run_code", { cell: cellId, hash: codeHash(code), ran: code });
    if (error) console.warn("run code not kept", error.message);
  } catch (e) {
    console.warn("run code not kept", e);
  }
}

/** The codes a cell ran, newest run first. */
export async function listRanCode(cellId: string): Promise<RanCode[]> {
  const { data, error } = await supabase().from("run_code").select("code_hash, last_ran_at, runs").eq("cell_id", cellId).order("last_ran_at", { ascending: false }).limit(200);
  if (error) throw new Error(error.message, { cause: error });
  return ((data ?? []) as { code_hash: string; last_ran_at: string; runs: number }[]).map((r) => ({ hash: r.code_hash, lastRanAt: r.last_ran_at, runs: r.runs }));
}

/** One of them, whole; null when it isn't kept. */
export async function readRanCode(cellId: string, hash: string): Promise<string | null> {
  const { data, error } = await supabase().from("run_code").select("code").eq("cell_id", cellId).eq("code_hash", hash).maybeSingle();
  if (error) throw new Error(error.message, { cause: error });
  return (data as { code: string } | null)?.code ?? null;
}
