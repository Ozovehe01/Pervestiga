// The Assistant's contract (lib/ai/contract.ts), kept in the database as the user (RLS applies):
// assistant_proposals and assistant_requirements. Every read fails soft (the request goes on with
// no contract, as before); every write is logged when it fails.
import { noteFacts, startEvidence, type CheckResult, type Decision, type NoteFacts, type Proposal, type Reading, type Requirement, type RequirementDraft } from "@/lib/ai/contract";
import type { Session } from "./session";

const P_COLS = "id, plan, gpu_minutes, run_max_minutes, status, sendbacks, decided_at, created_at";
const R_COLS = "id, quote, what, kind, check_kind, min_count, hard, status, evidence";

export type Contract = {
  /** The proposal waiting for the user's answer. */
  pending: Proposal | null;
  /** The approved plan being worked on. */
  active: Proposal | null;
  /** The latest plan's items (the active one, else the pending one, else the last one closed). */
  reqs: Requirement[];
  /** The plan the items belong to. */
  owner: Proposal | null;
  /** GPU minutes used since the active plan was approved. */
  used: number | null;
};

export const NO_CONTRACT: Contract = { pending: null, active: null, reqs: [], owner: null, used: null };

export const db = (session: Session) => session.db.from?.bind(session.db);

export async function loadContract(session: Session, noteId: string | undefined): Promise<Contract> {
  const from = db(session);
  if (!from || !noteId) return NO_CONTRACT;
  try {
    const r = await from("assistant_proposals").select(P_COLS).eq("note_id", noteId).order("created_at", { ascending: false }).limit(12);
    if (r.error) throw r.error;
    const rows = (r.data ?? []) as Proposal[];
    const pending = rows.find((p) => p.status === "pending") ?? null;
    const active = rows.find((p) => p.status === "approved") ?? null;
    const owner = active ?? pending ?? rows.find((p) => p.status === "done" || p.status === "escalated") ?? null;
    let reqs: Requirement[] = [];
    if (owner) {
      const q = await from("assistant_requirements").select(R_COLS).eq("proposal_id", owner.id).order("created_at");
      if (q.error) throw q.error;
      reqs = (q.data ?? []) as Requirement[];
    }
    return { pending, active, reqs, owner, used: active ? await gpuUsed(session, noteId, active) : null };
  } catch (e) {
    console.warn("contract: not read", e);
    return NO_CONTRACT;
  }
}

async function gpuUsed(session: Session, noteId: string, p: Proposal): Promise<number | null> {
  const r = await Promise.resolve(session.db.rpc("note_gpu_minutes", { p_note: noteId, p_since: p.decided_at ?? p.created_at })).catch((e: unknown) => ({ data: null, error: e }));
  if (r.error) {
    console.warn("contract: GPU minutes not read", r.error);
    return null;
  }
  const n = Number(r.data);
  if (!Number.isFinite(n)) return null;
  // The machines with a GPU the Assistant started for the note (machine-gpu.ts) have no cell to be counted by.
  const from = db(session);
  if (!from) return n;
  const own = await from("server_runs").select("started_at, finished_at").eq("meta->>machine", noteId).gte("started_at", p.decided_at ?? p.created_at);
  if (own.error) {
    console.warn("contract: GPU machines not read", own.error);
    return null;
  }
  return ((own.data ?? []) as { started_at: string; finished_at: string }[]).reduce((sum, m) => sum + (Date.parse(m.finished_at) - Date.parse(m.started_at)) / 60_000, n);
}

/** The note's figures and words now (for the gate, and the start count of a report item). */
export async function readFacts(session: Session, noteId: string): Promise<(NoteFacts & { text: string }) | null> {
  const from = db(session);
  if (!from) return null;
  try {
    const [n, c] = await Promise.all([
      from("notes").select("notes").eq("id", noteId).maybeSingle(),
      from("cells").select("position, last_run, note_before, note_after").eq("note_id", noteId).order("position"),
    ]);
    if (n.error || c.error) throw n.error ?? c.error;
    const text = ((n.data as { notes?: string } | null)?.notes) ?? "";
    return { ...noteFacts(text, (c.data ?? []) as Parameters<typeof noteFacts>[1]), text };
  } catch (e) {
    console.warn("contract: note not read", e);
    return null;
  }
}

async function addRequirements(session: Session, noteId: string, proposalId: string, drafts: readonly RequirementDraft[]): Promise<void> {
  if (!drafts.length) return;
  const words = drafts.some((d) => d.check === "report") ? ((await readFacts(session, noteId))?.reportWords ?? 0) : 0;
  const rows = drafts.map((d) => ({
    note_id: noteId,
    proposal_id: proposalId,
    quote: d.quote,
    what: d.what,
    kind: d.kind,
    check_kind: d.check,
    min_count: d.count,
    hard: d.hard,
    ...(d.check === "report" ? { evidence: startEvidence(words) } : {}),
  }));
  const r = await db(session)!("assistant_requirements").insert(rows);
  if (r.error) console.warn("contract: requirements not saved", r.error.code, r.error.message);
}

async function setStatus(session: Session, id: string, status: string, extra: Record<string, unknown> = {}): Promise<void> {
  const r = await db(session)!("assistant_proposals").update({ status, ...extra }).eq("id", id);
  if (r.error) console.warn("contract: proposal not updated", r.error.code, r.error.message);
}

/** The GPU minutes the user grants when they say "use the GPU" with no amount: an hour past what's used. */
const GPU_TOP_UP = 60;

/**
 * Applies the server's decision on the user's message before the agent runs: binds an approval to
 * its proposal, closes a rejected or replaced one, starts new work the user said to start, adds the
 * items the message asked for, and tops up the GPU when they allowed it. Returns what the agent is
 * told about it ("" for nothing).
 */
export async function applyDecision(session: Session, noteId: string | undefined, c: Contract, d: Decision, reading: Reading | null): Promise<string> {
  if (!db(session) || !noteId) return "";
  const said: string[] = [];
  try {
    const now = new Date().toISOString();
    if (d.close) await setStatus(session, d.close.id, d.close.status, { decided_at: now });
    let target: Proposal | null = c.active;
    if (d.approve) {
      if (c.active && c.active.id !== d.approve) await setStatus(session, c.active.id, "superseded", { closed_at: now });
      await setStatus(session, d.approve, "approved", { decided_at: now });
      target = c.pending;
      said.push("The user approved your proposal: do it now, within its budget.");
    }
    if (d.startNow) {
      if (c.active) await setStatus(session, c.active.id, "superseded", { closed_at: now });
      const r = await db(session)!("assistant_proposals").insert({ note_id: noteId, plan: "(started at the user's word, without a proposal)", gpu_minutes: reading?.gpu ? GPU_TOP_UP : 0, status: "approved", decided_at: now }).select(P_COLS).single();
      if (r.error) console.warn("contract: proposal not saved", r.error.code, r.error.message);
      target = (r.data as Proposal | null) ?? null;
    }
    const drafts = reading?.requirements ?? [];
    if (target && drafts.length && (d.approve || d.startNow || reading?.intent === "instruction" || reading?.intent === "approve")) await addRequirements(session, noteId, target.id, drafts);
    if (target && reading?.gpu && d.gpuOk) {
      const used = (await gpuUsed(session, noteId, target)) ?? 0;
      const want = Math.ceil(used) + GPU_TOP_UP;
      if (want > target.gpu_minutes) {
        await setStatus(session, target.id, target.status === "pending" ? "approved" : target.status, { gpu_minutes: Math.min(1440, want) });
        said.push(`The user allowed GPU use in this message: the plan's GPU budget is now ${want} min in total (${Math.round(used)} used).`);
      }
    }
  } catch (e) {
    console.warn("contract: decision not saved", e);
  }
  return said.join(" ");
}

/** Saves a proposal the user is shown (replacing any pending one) with its budget and items. */
export async function saveProposal(session: Session, noteId: string | undefined, c: Contract, plan: string, budget: { gpu: number; runMax: number }, drafts: readonly RequirementDraft[]): Promise<void> {
  if (!db(session) || !noteId) return;
  try {
    if (c.pending) await setStatus(session, c.pending.id, "superseded", { decided_at: new Date().toISOString() });
    const r = await db(session)!("assistant_proposals").insert({ note_id: noteId, plan: plan.slice(0, 20_000), gpu_minutes: budget.gpu, run_max_minutes: budget.runMax }).select("id").single();
    if (r.error || !r.data) {
      console.warn("contract: proposal not saved", r.error?.code, r.error?.message);
      return;
    }
    // Its items: what this message asked for, and the open items of the plan it replaces or extends.
    const carried = c.reqs.filter((q) => q.status !== "met" && q.status !== "dropped").map((q) => ({ quote: q.quote, what: q.what, kind: q.kind === "constraint" ? ("constraint" as const) : ("deliverable" as const), check: q.check_kind, count: q.min_count, hard: q.hard }));
    const seen = new Set<string>();
    const all = [...carried, ...drafts].filter((q) => (seen.has(q.quote) ? false : (seen.add(q.quote), true)));
    await addRequirements(session, noteId, (r.data as { id: string }).id, all);
  } catch (e) {
    console.warn("contract: proposal not saved", e);
  }
}

/** Records the gate's result: each item's status and evidence, the send-back count, and the plan's end. */
export async function recordGate(session: Session, owner: Proposal, checks: readonly CheckResult[], outcome: "sent_back" | "done" | "escalated"): Promise<void> {
  const from = db(session);
  if (!from) return;
  try {
    for (const ch of checks) {
      if (ch.pass === null && outcome !== "done") continue;
      const status = outcome === "done" ? "met" : ch.pass ? "met" : "unmet";
      await from("assistant_requirements").update({ status, evidence: ch.why.slice(0, 4_000), updated_at: new Date().toISOString() }).eq("id", ch.id);
    }
    const extra = outcome === "sent_back" ? { sendbacks: owner.sendbacks + 1 } : { closed_at: new Date().toISOString() };
    await setStatus(session, owner.id, outcome === "sent_back" ? owner.status : outcome, extra);
    owner.sendbacks += outcome === "sent_back" ? 1 : 0;
  } catch (e) {
    console.warn("contract: gate not recorded", e);
  }
}

export type RunBudget = { proposal: Proposal; used: number };

/** The note a cell is in, when the caller may see it. */
export async function noteOf(session: Session, cellId: string): Promise<string | null> {
  const from = db(session);
  if (!from) return null;
  try {
    const cell = await from("cells").select("note_id").eq("id", cellId).maybeSingle();
    return (cell.data as { note_id?: string } | null)?.note_id ?? null;
  } catch (e) {
    console.warn("contract: note not read", e);
    return null;
  }
}

/** The approved plan of the cell's note and the GPU minutes it has used; null when there's none. */
export async function runBudget(session: Session, cellId: string): Promise<RunBudget | null> {
  const noteId = await noteOf(session, cellId);
  return noteId ? noteBudget(session, noteId) : null;
}

/** The same, for a note. */
export async function noteBudget(session: Session, noteId: string): Promise<RunBudget | null> {
  const from = db(session);
  if (!from) return null;
  try {
    const p = await from("assistant_proposals").select(P_COLS).eq("note_id", noteId).eq("status", "approved").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const proposal = p.data as Proposal | null;
    if (!proposal) return null;
    return { proposal, used: (await gpuUsed(session, noteId, proposal)) ?? 0 };
  } catch (e) {
    console.warn("contract: budget not read", e);
    return null;
  }
}
