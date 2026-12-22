// The Assistant's kept requests (supabase/migrations/20261222010000_assistant_jobs.sql) against the real SQL.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { migratedDb } from "./sql/pg";

let db: PGlite;
beforeAll(async () => {
  db = await migratedDb();
}, 60_000);

const ME = "9f000000-0000-4000-8000-0000000000e1";
const YOU = "9f000000-0000-4000-8000-0000000000e2";
const NOTE = "9f000000-0000-4000-8000-0000000000e3";
const A = "9f000000-0000-4000-8000-0000000000e4";
const B = "9f000000-0000-4000-8000-0000000000e5";

async function as(tx: Transaction, user: string, sql: string, args: unknown[] = []) {
  await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
  await tx.exec("set local role authenticated");
  const r = await tx.query(sql, args);
  await tx.exec("reset role");
  return r;
}
const inTx = (f: (tx: Transaction) => Promise<void>) =>
  db.transaction(async (tx) => {
    await tx.query("insert into auth.users (id) values ($1), ($2)", [ME, YOU]);
    await tx.query("insert into public.notes (id, user_id, notes) values ($1, $2, '')", [NOTE, ME]);
    await f(tx);
    await tx.rollback();
  });
const KEEP = "insert into public.assistant_jobs (note_id, holder, state) values ($1, $2, '{}')";
const CLAIM = "update public.assistant_jobs set holder = $3, driver = 'server' where note_id = $1 and holder = $2 returning holder";

describe("the Assistant's kept requests", () => {
  it("one a note; a claim moves it to one holder only", () => inTx(async (tx) => {
    await as(tx, ME, KEEP, [NOTE, A]);
    expect((await as(tx, ME, CLAIM, [NOTE, A, B])).rows).toEqual([{ holder: B }]);
    expect((await as(tx, ME, CLAIM, [NOTE, A, A])).rows).toEqual([]);
  }));
  it("are the owner's alone", () => inTx(async (tx) => {
    await as(tx, ME, KEEP, [NOTE, A]);
    expect((await as(tx, YOU, "select 1 from public.assistant_jobs")).rows).toHaveLength(0);
    expect((await as(tx, YOU, CLAIM, [NOTE, A, B])).rows).toHaveLength(0);
    await expect(as(tx, YOU, "insert into public.assistant_jobs (note_id, holder, state) values ($1, $2, '{}') on conflict (note_id) do nothing", ["9f000000-0000-4000-8000-0000000000e9", A])).rejects.toThrow();
  }));
  it("go with their note", () => inTx(async (tx) => {
    await as(tx, ME, KEEP, [NOTE, A]);
    await tx.query("delete from public.notes where id = $1", [NOTE]);
    expect((await tx.query("select 1 from public.assistant_jobs")).rows).toHaveLength(0);
  }));
});
