// Server-side only: the Assistant after the page is left. The same loop the page runs (lib/ai/
// agent.ts runAgent) goes on here from its last kept step, over the note as saved, with every cell
// run on the server. It acts as the user with the token the page came with, through the app's own
// routes, so every limit, approval and budget holds as it does on the page. A function lives five
// minutes, so the work is passed on to a fresh one between steps (and while it waits for a run); when
// the token is about to run out it stops, kept whole, and the note goes on with it when next opened.
import { machineOver } from "@/lib/ai/machine";
import { hasChanges, keptChanges, runAgent, type AgentCell, type AgentCheckpoint, type AgentNote, type AgentReply, type AgentState } from "@/lib/ai/agent";
import { keptAnswer } from "@/lib/ai/agent-answer";
import { AWAY, type JobState } from "@/lib/ai/agent-job";
import { wholeRequest } from "@/lib/ai/steer";
import type { SeeReply } from "@/lib/ai/seer";
import { languageConfig, isLanguageId } from "@/lib/code/languages";
import { otherNotesOf } from "@/lib/data/other-notes";
import { modelLabOf, said } from "@/lib/lab/routes";
import { endPosition } from "@/lib/notes/positions";
import type { Cell, LastRun } from "@/lib/notes/schemas";
import { findDatasets } from "@/lib/run/dataset-find";
import { codeHash, toLastRun, type Chunk } from "@/lib/run/last-run";
import { manifest as manifestSchema, MIME, OUTPUTS_BUCKET, outputDir, outputPath, outputPaths, toSee, withSeen, type CapturedOutputs, type SavedOutputs } from "@/lib/run/outputs";
import { DATA_BUCKET } from "@/lib/run/datasets-match";
import { withNetwork } from "@/lib/run/network-line";
import { answer, backgroundResult, PENDING_COLUMNS, pendingRun, pollDelay, toRunResult, type BackgroundRun } from "@/lib/run/server-result";
import { runsOnServer, type ServerRunResponse } from "@/lib/run/server-languages";
import type { RunResult } from "@/lib/run/types";
import { displayTitle } from "@/lib/ui/format";
import { userMessage } from "@/lib/ui/user-message";
import type { UserDb } from "./session";

/** How a function's five minutes are spent: no new AI step starts after `lastStep`, and it passes on by `end`. */
export const FUNCTION_MS = { lastStep: 120_000, end: 280_000 } as const;
/** Stops this long before the user's token runs out, so what it has done is still saved. */
export const TOKEN_MARGIN_MS = 90_000;

export interface AwayDeps {
  /** The user's own database, storage and functions. */
  db: UserDb;
  userId: string;
  /** The app's routes, as the user. */
  call: (path: string, init?: { method?: "GET" | "POST" | "DELETE"; body?: string; signal?: AbortSignal; model?: string }) => Promise<Response>;
  /** Passes the request on to a fresh function; false when it couldn't. */
  passOn: (holder: string) => Promise<boolean>;
  /** When the user's token runs out (ms). */
  expiresAt: number;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

type Why = "pass" | "pause" | "stop" | "lost";
class Halt extends Error {
  constructor(readonly why: Why) {
    super(why);
  }
}

const sleepFor = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    if (signal.aborted) return done();
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), done()), { once: true });
  });

function ok<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message, { cause: res.error });
  return res.data as NonNullable<T>;
}

/** What became of this function's share of the work. */
export type AwayEnd = Why | "ended";

/** Goes on with a claimed request (`holder` is this function's) until it ends, is stopped, or has to be passed on or paused. */
export async function driveAway(deps: AwayDeps, noteId: string, holder: string, state: JobState): Promise<AwayEnd> {
  const { db } = deps;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? sleepFor;
  const started = now();
  const ctrl = new AbortController();
  const halt = (why: Why) => ctrl.signal.aborted || ctrl.abort(new Halt(why));
  const tokenOut = () => now() > deps.expiresAt - TOKEN_MARGIN_MS;
  const mine = () => ({ note_id: noteId, holder });

  // ---- where it stands, kept as it goes: one write at a time, the newest state wins
  const undo = state.undo;
  let checkpoint: AgentCheckpoint = state.checkpoint;
  let shown: AgentState | null = null;
  let dirty = false;
  let writing: Promise<void> | null = null;
  const lease = () => new Date(now() + AWAY.leaseMs).toISOString();
  const write = async (extra: Record<string, unknown> = {}) => {
    dirty = false;
    const kept: JobState = { ...state, undo, checkpoint };
    const res = await db.from("assistant_jobs").update({ state: kept, ...(shown ? { shown } : {}), lease: lease(), ...extra }).match(mine()).select("status").maybeSingle();
    if (res.error) console.warn("assistant job not kept", res.error.message);
    else if (!res.data) halt("lost");
    else if (res.data.status === "stopping") halt("stop");
  };
  const keep = () => {
    dirty = true;
    writing ??= (async () => {
      while (dirty) await write().catch((e: unknown) => console.warn("assistant job not kept", e));
      writing = null;
    })();
  };

  // ---- its sign that it is still at it, and its look at Stop, at the clock and at the token
  let over = false;
  const beat = new AbortController();
  const beating = (async () => {
    while (!over) {
      await sleep(AWAY.beatMs, beat.signal);
      if (over) return;
      const res = await db.from("assistant_jobs").update({ lease: lease(), ...(shown ? { shown } : {}) }).match(mine()).select("status").maybeSingle();
      if (!res.error && !res.data) halt("lost");
      else if (res.data?.status === "stopping") halt("stop");
      else if (tokenOut()) halt("pause");
      else if (now() - started > FUNCTION_MS.end) halt("pass");
    }
  })().catch((e: unknown) => console.warn("assistant job beat failed", e));

  const ask = async (body: unknown, signal: AbortSignal): Promise<AgentReply> => {
    if (tokenOut()) halt("pause");
    else if (now() - started > FUNCTION_MS.lastStep) halt("pass");
    signal.throwIfAborted();
    const left = AbortSignal.timeout(Math.max(1, FUNCTION_MS.end - 5_000 - (now() - started)));
    try {
      return await answer<AgentReply>("/api/agent", await deps.call("/api/agent", { method: "POST", body: JSON.stringify(body), signal: AbortSignal.any([signal, left]), model: state.model }));
    } catch (e) {
      if (left.aborted && !signal.aborted) throw Object.assign(new Error("the step took too long"), { code: "timeout" });
      throw e;
    }
  };

  let end: AwayEnd = "ended";
  try {
    const note = savedNote(deps, noteId, ctrl.signal, sleep, now);
    let final: AgentState;
    try {
      final = await runAgent(state.request, note, ask, (s) => void (shown = s), undo, ctrl.signal, state.history, new Set(state.mine), {
        resume: state.checkpoint,
        // Written on the page just before it was left: read at its next step.
        steer: {
          goOn: true,
          waiting: () => !!state.waiting?.length,
          take: () => {
            const wrote = state.waiting ?? [];
            state.waiting = [];
            return wrote;
          },
        },
        onCheckpoint: (c) => {
          checkpoint = c;
          keep();
        },
      });
    } catch (e) {
      if (!ctrl.signal.aborted) console.warn("assistant away: the request failed", e);
      const { steps, plan } = (e ?? {}) as { steps?: AgentState["steps"]; plan?: AgentState["plan"] };
      final = { status: "failed", steps: steps ?? [], message: userMessage(e, "agent"), ...(plan ? { plan } : {}) };
    }
    const why = ctrl.signal.reason instanceof Halt ? ctrl.signal.reason.why : null;
    if (why && final.status !== "done") end = why;
    if (writing) await writing;
    if (end === "lost") return end;
    if (end === "pass") {
      const passes = (state.passes ?? 0) + 1;
      if (passes <= AWAY.maxPasses) {
        state.passes = passes;
        await write();
        if (await deps.passOn(holder)) return end;
      }
      end = "pause";
    }
    if (end === "pause") {
      await write({ status: "paused" });
      return end;
    }
    // Ended: kept with the note as the page would keep it, then the job is gone. Stopped having changed nothing: nothing to keep.
    if (final.status !== "stopped" || hasChanges(keptChanges(undo))) {
      const kept = keptAnswer(final, { at: state.at, undo }, new Date(now()).toISOString());
      const row = { note_id: noteId, task: "ask", request: wholeRequest(state.request, checkpoint.said), answer: kept };
      let res = await db.from("assistant_turns").insert(row);
      if (res.error) res = (await sleep(2_000, new AbortController().signal), await db.from("assistant_turns").insert(row));
      if (res.error) {
        // Not lost: the note picks it up again from its last step.
        console.error("assistant turn not saved", res.error.message);
        await write({ status: "paused" });
        return "pause";
      }
    }
    await db.from("assistant_jobs").delete().match(mine());
    return end;
  } finally {
    over = true;
    beat.abort();
    await beating;
  }
}

const NOT_OPEN = "can't be done with the note closed; do the step another way, or say what is left for when the user opens it";

/** The note as saved, for the loop: what the page does with its cells, done on the rows, with every run on the server. */
function savedNote(deps: AwayDeps, noteId: string, stop: AbortSignal, sleep: NonNullable<AwayDeps["sleep"]>, now: () => number): AgentNote {
  const { db } = deps;
  const post = (path: string, body: unknown, signal = stop) => deps.call(path, { method: "POST", body: JSON.stringify(body), signal });
  const cellsNow = async () => ok(await db.from("cells").select("*").eq("note_id", noteId).order("position").order("created_at")) as Cell[];
  const theCell = async (id: string) => {
    const cell = (await cellsNow()).find((c) => c.id === id);
    if (!cell) throw new Error("that cell is gone from the note");
    return cell;
  };
  const noteNow = async () => ok(await db.from("notes").select("title, notes, outcome, parent_id").eq("id", noteId).is("deleted_at", null).single()) as { title: string; notes: string; outcome: "success" | "failed" | null; parent_id: string | null };
  const others = otherNotesOf(db);

  /** Saves a finished run as the page does: its files, the cell's last run, the Runs table; then the replaced run's files go. */
  async function saveRun(cell: Cell, chunks: Chunk[], r: RunResult, code: string, since: string): Promise<void> {
    // The page may have come back meanwhile and saved this run itself.
    const before = (await theCell(cell.id)).last_run;
    if (before && before.code_hash === codeHash(code) && Date.parse(before.ran_at) > Date.parse(since)) return;
    const saved = r.outputs ? await uploadOutputs(db, deps.userId, cell.id, r.outputs).catch((e: unknown) => (console.warn("run outputs not saved", e), null)) : null;
    const run: LastRun = toLastRun(chunks, r, "server", code, new Date(now()), saved, r.logged ?? r.outputs?.manifest.logged ?? null);
    ok(await db.from("cells").update({ last_run: run }).eq("id", cell.id).select("id"));
    if (run.logged) {
      const row = { note_id: noteId, cell_id: cell.id, ran_at: run.ran_at, outcome: run.outcome, ms: run.ms, where: run.where, code_hash: run.code_hash, logged: run.logged };
      const res = await db.from("experiment_runs").insert(row);
      if (res.error) console.warn("experiment run not recorded", res.error.message);
    }
    if (r.serverRunId) await db.from("server_runs").update({ result: null }).eq("id", r.serverRunId);
    if (before?.outputs && before.outputs.dir !== saved?.dir) await db.storage.from(OUTPUTS_BUCKET).remove(outputPaths(before.outputs));
  }

  /** The run of this cell's code as it is now that is already going (or done, its result not saved yet): the one the page had started. */
  async function going(cell: Cell): Promise<BackgroundRun | null> {
    const { data } = await db.from("server_runs").select(PENDING_COLUMNS).eq("cell_id", cell.id).order("started_at", { ascending: false }).limit(1).maybeSingle();
    const run = pendingRun(data);
    return run?.codeHash === codeHash(cell.content) ? run : null;
  }

  return {
    id: noteId,
    read: async () => {
      const [n, cells] = await Promise.all([noteNow(), cellsNow()]);
      return { title: displayTitle(n.title), body: n.notes, cells: cells as AgentCell[], outcome: n.outcome };
    },
    add: async (language, code) => {
      const id = crypto.randomUUID();
      ok(await db.from("cells").insert({ id, note_id: noteId, position: endPosition(await cellsNow()), filename: "", language, content: code }).select("id"));
      return id;
    },
    setCode: async (id, code) => {
      // The same code again isn't an edit: a run of it already going stays this code's run.
      if ((await theCell(id)).content === code) return;
      ok(await db.from("cells").update({ content: code }).eq("id", id).select("id"));
    },
    setBody: async (text) => void ok(await db.from("notes").update({ notes: text }).eq("id", noteId).select("id")),
    setCellNote: async (id, side, text) => void ok(await db.from("cells").update(side === "before" ? { note_before: text } : { note_after: text }).eq("id", id).select("id")),
    remove: async (id) => {
      const cell = (await cellsNow()).find((c) => c.id === id);
      if (!cell) return;
      ok(await db.from("cells").delete().eq("id", id).select("id"));
      if (cell.last_run?.outputs) await db.storage.from(OUTPUTS_BUCKET).remove(outputPaths(cell.last_run.outputs));
    },
    run: async (id, _where, agent) => {
      const cell = await theCell(id);
      if (!runsOnServer(cell.language)) throw new Error(`running ${isLanguageId(cell.language) ? languageConfig(cell.language).label : "this language"} ${NOT_OPEN}`);
      const code = cell.content;
      const chunks: Chunk[] = [];
      const out = (stream: Chunk["stream"], text: string) => void chunks.push({ stream, text });
      const since = new Date(now()).toISOString();
      let run = await going(cell);
      if (!run) {
        const kept = await db.rpc("keep_run_code", { cell: id, hash: codeHash(code), ran: code });
        if (kept.error) console.warn("run code not kept", kept.error.message);
        try {
          run = await answer<BackgroundRun>("/api/runs", await post("/api/runs", { language: cell.language, code, cellId: id, ...(agent ? { agent } : {}) }));
        } catch (e) {
          stop.throwIfAborted();
          return await saveRun(cell, chunks, { outcome: "error", error: { text: userMessage(e, "run_server"), line: null }, ms: 0 }, code, since);
        }
      }
      while (run.status === "running" && !stop.aborted) {
        await sleep(Math.max(3_000, pollDelay(now() - Date.parse(run.startedAt))), stop);
        if (stop.aborted) break;
        const res: Response | null = await deps.call(`/api/runs/${run.id}`, { signal: stop }).catch(() => null);
        if (res?.status === 404) throw new Error("this server run is no longer available");
        if (res?.ok) run = (await res.json()) as BackgroundRun;
      }
      if (stop.aborted) {
        // Stop ends the run too; passed on or paused, it goes on by itself and is picked up where it is.
        if (!(stop.reason instanceof Halt) || stop.reason.why !== "stop") throw stop.reason;
        const res = await deps.call(`/api/runs/${run.id}`, { method: "DELETE" }).catch(() => null);
        run = res?.ok ? ((await res.json()) as BackgroundRun) : { ...run, status: "stopped" };
      }
      // Done with no result left: the page came back, showed it and saved it.
      if (run.status === "done" && !run.result) return;
      await saveRun(cell, chunks, backgroundResult(run, out), code, run.startedAt);
    },
    see: async (id, signal) => {
      const cell = await theCell(id);
      const run = cell.last_run;
      const items = toSee(run?.outputs);
      if (!run?.outputs || !items.length) return;
      const title = displayTitle((await noteNow()).title).slice(0, 300);
      const reply = await post("/api/see", { dir: run.outputs.dir, items, title, code: cell.content.slice(0, 3000), printed: run.stdout.slice(-1500) }, signal).then((r) => (r.ok ? (r.json() as Promise<SeeReply>) : null)).catch(() => null);
      if (!reply?.seen.length || signal.aborted) return;
      const last = (await theCell(id)).last_run;
      if (!last?.outputs || last.ran_at !== run.ran_at) return;
      await db.from("cells").update({ last_run: { ...last, outputs: withSeen(last.outputs, reply.seen) } }).eq("id", id);
    },
    others: {
      find: async (query, from) => {
        if (from) return others.find(query, from);
        const n = await noteNow();
        return others.find(query, { id: noteId, parent_id: n.parent_id, body: n.notes });
      },
      open: (id) => others.open(id),
    },
    data: {
      list: async () => ok(await db.storage.from(DATA_BUCKET).list(deps.userId, { limit: 1000, sortBy: { column: "updated_at", order: "desc" } })).filter((f) => f.name && !f.name.startsWith(".")).map((f) => ({ name: f.name, size: Number((f.metadata as { size?: number } | null)?.size ?? 0) })),
      save: async (url, name) => answer<{ name: string; size: number }>("/api/data/fetch", await post("/api/data/fetch", { url, ...(name ? { name } : {}) })),
      find: (query) => findDatasets(query, (path) => deps.call(path, { signal: stop })),
    },
    papers: async (query, since) => said(await deps.call(`/api/papers/search?q=${encodeURIComponent(query)}${since ? `&since=${since}` : ""}`, { signal: stop }), "Couldn’t reach the paper indexes."),
    models: modelLabOf((path, init) => deps.call(path, { ...init, signal: stop })),
    machine: machineOver(noteId, async (body, signal) => answer("/api/machine", await post("/api/machine", body, signal ?? stop))),
    // try_code, on the server whatever was asked for: there is no device here.
    scratch: async (language, code, _where, signal) => {
      const t0 = now();
      if (!runsOnServer(language)) throw new Error(`running ${languageConfig(language).label} ${NOT_OPEN}`);
      try {
        const { chunks, result } = toRunResult(await answer<ServerRunResponse>("/api/run", await post("/api/run", { language, code: withNetwork(language, code), agent: { gpuOk: false } }, signal)));
        const text = (s: Chunk["stream"]) => chunks.filter((c) => c.stream === s).map((c) => c.text).join("").slice(-60_000);
        const err = text("stderr");
        return { outcome: result.outcome, stdout: text("stdout"), stderr: [err, result.outcome !== "ok" && result.error?.text && !err.includes(result.error.text) ? result.error.text : ""].filter(Boolean).join("\n"), ms: result.ms, where: "server" };
      } catch (e) {
        signal.throwIfAborted();
        return { outcome: "error", stdout: "", stderr: userMessage(e, "run_server"), ms: now() - t0, where: "server" };
      }
    },
  };
}

/** A run's figures, tables and charts into the user's private outputs, in a folder of their own (as lib/run/output-store.ts does from the page). */
async function uploadOutputs(db: UserDb, userId: string, cellId: string, captured: CapturedOutputs): Promise<SavedOutputs> {
  const parsed = manifestSchema.parse(captured.manifest);
  const dir = outputDir(userId, cellId, crypto.randomUUID());
  await Promise.all(
    parsed.items.flatMap((i) => Object.values(i.files) as string[]).map(async (name) => {
      const data = captured.files[name];
      if (!data) throw new Error(`Output file ${name} is missing`);
      const { error } = await db.storage.from(OUTPUTS_BUCKET).upload(outputPath(dir, name), data, { contentType: MIME[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream", upsert: false });
      if (error) throw new Error(error.message, { cause: error });
    }),
  );
  return { ...parsed, dir };
}
