// The code of every run (supabase/migrations/20261222000000_run_code.sql) against the real SQL.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { migratedDb } from "./sql/pg";

let db: PGlite;
beforeAll(async () => {
  db = await migratedDb();
}, 60_000);

const ME = "9f000000-0000-4000-8000-0000000000f1";
const YOU = "9f000000-0000-4000-8000-0000000000f2";
const NOTE = "9f000000-0000-4000-8000-0000000000f3";
const CELL = "9f000000-0000-4000-8000-0000000000f4";

async function as(tx: Transaction, user: string, sql: string, args: unknown[] = []) {
  await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
  await tx.exec("set local role authenticated");
  const r = await tx.query(sql, args);
  await tx.exec("reset role");
  return r;
}
async function setup(tx: Transaction) {
  await tx.query("insert into auth.users (id) values ($1), ($2)", [ME, YOU]);
  await tx.query("insert into public.notes (id, user_id, notes) values ($1, $2, '')", [NOTE, ME]);
  await tx.query("insert into public.cells (id, note_id, user_id, language, content, position) values ($1, $2, $3, 'python', 'x', 0)", [CELL, NOTE, ME]);
}
const KEEP = "select public.keep_run_code($1, $2, $3)";
const inTx = (f: (tx: Transaction) => Promise<void>) => db.transaction(async (tx) => { await setup(tx); await f(tx); await tx.rollback(); });

describe("the code of every run", () => {
  it("is kept once per different code, counting its runs", () => inTx(async (tx) => {
    for (const [h, c] of [["a", "print(1)"], ["b", "print(2)"], ["a", "print(1)"]]) await as(tx, ME, KEEP, [CELL, h, c]);
    expect((await as(tx, ME, "select code_hash, code, runs from public.run_code order by code_hash")).rows).toEqual([{ code_hash: "a", code: "print(1)", runs: 2 }, { code_hash: "b", code: "print(2)", runs: 1 }]);
  }));

  it("is the owner's alone, and only the function writes it", () => inTx(async (tx) => {
    await as(tx, YOU, KEEP, [CELL, "a", "theirs"]); // not their cell: nothing is kept
    await as(tx, ME, KEEP, [CELL, "a", "mine"]);
    expect((await as(tx, YOU, "select 1 from public.run_code")).rows).toHaveLength(0);
    expect((await tx.query("select code from public.run_code")).rows).toEqual([{ code: "mine" }]);
    // No policy lets anyone write it directly, whatever the role is granted.
    for (const sql of ["update public.run_code set code = 'x'", "delete from public.run_code"]) expect((await as(tx, ME, sql)).affectedRows).toBe(0);
    await tx.exec("savepoint s");
    await expect(as(tx, ME, "insert into public.run_code (user_id, cell_id, code_hash, code) values ($1, $2, 'z', 'z')", [ME, CELL])).rejects.toThrow(/row-level security/);
    await tx.exec("rollback to savepoint s");
  }));

  it("keeps the newest 100 and 4 MB, and always the code of a run in the Runs table", () => inTx(async (tx) => {
    await tx.query("insert into public.run_code (user_id, cell_id, code_hash, code, last_ran_at) select $1, $2, 'h' || i, 'c', now() - make_interval(mins => i) from generate_series(1, 120) i", [ME, CELL]);
    await tx.query(`insert into public.experiment_runs (user_id, note_id, cell_id, outcome, ms, "where", code_hash, logged) values ($1, $2, $3, 'ok', 1, 'browser', 'h119', '{"a":1}')`, [ME, NOTE, CELL]);
    await as(tx, ME, KEEP, [CELL, "new", "print()"]);
    const left = (await tx.query<{ code_hash: string }>("select code_hash from public.run_code")).rows.map((r) => r.code_hash);
    expect(left).toHaveLength(101);
    expect(left).toEqual(expect.arrayContaining(["new", "h99", "h119"]));
    expect(left).not.toContain("h100");
    for (const h of ["big1", "big2", "big3", "big4", "big5"]) {
      await as(tx, ME, KEEP, [CELL, h, "x".repeat(1_048_576)]);
      await tx.query("update public.run_code set last_ran_at = now() - make_interval(secs => 10 - $1::int) where code_hash = $2", [Number(h.slice(3)), h]);
    }
    await as(tx, ME, KEEP, [CELL, "last", "y"]);
    const now = (await tx.query<{ code_hash: string }>("select code_hash from public.run_code")).rows.map((r) => r.code_hash);
    expect(now).toEqual(expect.arrayContaining(["last", "big5", "h119"]));
    expect(now).not.toContain("big1");
  }));

  it("goes with its cell", () => inTx(async (tx) => {
    await as(tx, ME, KEEP, [CELL, "a", "x"]);
    await tx.query("delete from public.cells where id = $1", [CELL]);
    expect((await tx.query("select 1 from public.run_code")).rows).toHaveLength(0);
  }));
});
