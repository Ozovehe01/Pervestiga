// The Assistant's contract with the user, decided by the server, not by the model it governs.
// (Research behind it: reports/Reliable research agent design.md.)
//
// 1. Reading the user's reply. A small model reads each new message against what it answers (the
//    pending proposal, the Assistant's last message, what the user asked for) and says what it means:
//    approve, change, reject, complaint, instruction, new work, question or chat. No keyword rules:
//    "Go, no more wasting my time pls" and "Write up" are read for what they mean.
// 2. The ledger: what the user asked for, quoted word for word, one item per deliverable or
//    constraint, kept in the database (assistant_requirements). The Assistant reads it every step and
//    can't edit it.
// 3. The finalize gate: work with a ledger isn't done while a hard item is open. The server checks the
//    note itself (figures exist, a written report exists), then the Referee judges the rest against
//    the user's words. At most MAX_SENDBACKS send-backs for the whole task, then it stops and says
//    plainly what passed and what didn't.
// 4. The budget: each approved plan carries GPU minutes and a longest-run cap; the run server checks
//    them before every run the Assistant starts (lib/server/run-prep.ts).
import type { AssistantHistory } from "./assistant";

export const INTENTS = ["approve", "change", "reject", "complaint", "instruction", "new_work", "question", "chat"] as const;
export type Intent = (typeof INTENTS)[number];
export const CHECK_KINDS = ["figure", "report", "answer", "other"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

export type RequirementDraft = { quote: string; what: string; kind: "deliverable" | "constraint"; check: CheckKind; count: number; hard: boolean };
export type Reading = { intent: Intent; confidence: number; gpu: boolean; go: boolean; requirements: RequirementDraft[] };

export type Proposal = { id: string; plan: string; gpu_minutes: number; run_max_minutes: number; status: string; sendbacks: number; decided_at: string | null; created_at: string };
export type Requirement = { id: string; quote: string; what: string; kind: string; check_kind: CheckKind; min_count: number; hard: boolean; status: string; evidence: string | null };

/** Send-backs for a whole task (not per request): then the user decides (Bounded Loops: a global repair budget). */
export const MAX_SENDBACKS = 3;
/** The longest a run the Assistant starts may take, by default: under the 60-minute platform limit, with room to save. */
export const RUN_MAX_MINUTES = 45;
/** The most a proposal may ask for (a line it writes; clamped). */
const GPU_MAX_MINUTES = 600;
/** Words of written prose the note needs before a "report" deliverable can pass the mechanical check. */
export const REPORT_MIN_WORDS = 150;

/** The reader's instructions (a small, fast model; JSON out). */
export const INTENT_RULES = `You read one message that a user sent to the AI assistant of a research notebook, with what came just before it, and say what the message means for the assistant. Reply with JSON only, no prose:
{"intent": "...", "confidence": 0.0-1.0, "gpu": true|false, "go": true|false, "requirements": [{"quote": "...", "what": "...", "kind": "deliverable"|"constraint", "check": "figure"|"report"|"answer"|"other", "count": 1, "hard": true|false}]}

intent, one of:
- approve: a yes to the pending proposal, or to what the assistant last offered or was doing: go, yes, start, continue, carry on, "do it", "you can continue now", even with impatience, insults or a small addition. "Go, no more wasting my time pls" is approve. "GPU is raised, continue from where you stopped" is approve.
- change: answers the pending proposal but changes its plan in a substantial way (other data, other method, other scope).
- reject: declines the pending proposal or what was offered.
- complaint: unhappy about what was or wasn't done ("you didn't do what I asked", "what are you doing", "why is it taking so long"), without a clear go-ahead to new work.
- instruction: a specific, bounded thing to do now whose result is clear: run, fix, edit or delete a named cell; write the summary, report or write-up; plot or print something named; explain. "Write up" is instruction.
- new_work: new or open-ended work that needs choices of data, method or evaluation: build, experiment, compare models, analyse, fine-tune. If the same message also says go or start, it is still new_work with "go": true.
- question: asks something without asking for anything to change.
- chat: greeting, thanks, small talk.

gpu: true only if this message asks for or allows GPU use ("use the GPU", "GPU is raised", "try GPU again").
go: true only for new_work that also says to start now without a proposal.
confidence: how sure you are of the intent.

requirements: every deliverable or constraint the user asks for in THIS message (for new_work, change, approve or instruction), and earlier ones they repeat here. Leave it empty for question, chat, reject and complaint. One item per distinct thing:
- quote: the user's exact words for it, copied, never paraphrased.
- what: the thing in a few plain words ("a written report of the results", "figures comparing the models", "say which model performs best").
- kind: deliverable (something to produce) or constraint (a rule: "full waveform", "fine-tuned", "use the GPU").
- check: figure (plots, charts, visuals; count = how many if they say), report (a written report, write-up or summary in the note), answer (a question the work must answer, e.g. which model is best), other.
- hard: true when the user plainly asked for it; false for taste words alone ("stunning", "nice").`;

/** What the reader is shown: what the message answers, then the message. */
export function intentQuestion(history: AssistantHistory, pending: Proposal | null, open: readonly Requirement[], request: string): string {
  const last = history.turns.at(-1);
  const lastText = last ? (last.answer.kind === "prose" ? last.answer.text : last.answer.summary) : "";
  return [
    pending ? `PENDING PROPOSAL (waiting for the user's answer):\n${cut(pending.plan, 2_500)}` : "No proposal is waiting for an answer.",
    last ? `THE USER'S PREVIOUS MESSAGE:\n${cut(last.request, 600)}\n\nTHE ASSISTANT'S LAST MESSAGE:\n${cut(lastText, 2_500)}` : "This is the first message of the conversation.",
    open.length ? `WHAT THE USER ASKED FOR EARLIER (still open):\n${open.map((r) => `- ${r.what} ("${cut(r.quote, 160)}")`).join("\n")}` : "",
    `THE USER'S MESSAGE NOW:\n${request}`,
  ].filter(Boolean).join("\n\n");
}

/** The reader's answer, or null when it can't be read (the route then falls back to proposing). */
export function readIntent(content: string): Reading | null {
  const json = /\{[\s\S]*\}/.exec(content)?.[0];
  if (!json) return null;
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  const intent = INTENTS.find((i) => i === v.intent);
  if (!intent) return null;
  const confidence = typeof v.confidence === "number" && Number.isFinite(v.confidence) ? Math.min(1, Math.max(0, v.confidence)) : 0.5;
  const requirements: RequirementDraft[] = [];
  for (const r of Array.isArray(v.requirements) ? v.requirements : []) {
    const o = (r ?? {}) as Record<string, unknown>;
    const quote = String(o.quote ?? "").trim().slice(0, 2_000);
    const what = String(o.what ?? "").trim().slice(0, 500);
    if (!quote || !what) continue;
    const check = CHECK_KINDS.find((c) => c === o.check) ?? "other";
    const count = typeof o.count === "number" && Number.isFinite(o.count) ? Math.min(50, Math.max(1, Math.round(o.count))) : 1;
    requirements.push({ quote, what, kind: o.kind === "constraint" ? "constraint" : "deliverable", check, count, hard: o.hard !== false });
    if (requirements.length >= 12) break;
  }
  return { intent, confidence, gpu: v.gpu === true, go: v.go === true, requirements };
}

/**
 * How closely the agent's first step is held, from what the message means:
 * - "block": anything that changes the note becomes a proposal first (new work, a change of plan, a complaint);
 * - "plan": only a multi-step plan becomes a proposal (a question, chat, a declined proposal, or an unreadable message);
 * - "none": it acts at once (an approval, an instruction, new work the user said to start).
 */
export type Hold = "block" | "plan" | "none";

export type Decision = {
  hold: Hold;
  /** The pending proposal this message approves (bound by id: used once). */
  approve?: string;
  /** The pending proposal this message rejects or replaces. */
  close?: { id: string; status: "rejected" | "superseded" };
  /** New work the user said to start: an approved proposal is made for it at once. */
  startNow?: boolean;
  gpuOk: boolean;
  /** Told to the agent for this request (system prompt). */
  note?: string;
};

export const COMPLAINT_NOTE =
  "The user is unhappy with the work. Don't start new experiments or runs. Reread what they asked for (the list above, in their own words) and say plainly which items are met, with the evidence in the note, and which are not. Then propose finishing only the items that aren't met, with how long it takes. Nothing else.";
export const REJECT_NOTE = "The user declined the proposal. Don't start it. Ask what they want instead, briefly.";

/** What the server does with the message, from its reading and the contract state. Pure. */
export function decide(reading: Reading | null, pending: Proposal | null, active: Proposal | null): Decision {
  const gpuIn = (p: Proposal | null) => !!p && p.gpu_minutes > 0;
  if (!reading) return { hold: pending ? "block" : "plan", gpuOk: gpuIn(active) };
  const gpu = reading.gpu;
  switch (reading.intent) {
    case "approve":
      if (pending) return { hold: "none", approve: pending.id, gpuOk: gpu || gpuIn(pending) };
      return { hold: "none", gpuOk: gpu || gpuIn(active) };
    case "change":
      return { hold: "block", ...(pending ? { close: { id: pending.id, status: "superseded" as const } } : {}), gpuOk: gpu || gpuIn(active) };
    case "reject":
      return { hold: "plan", ...(pending ? { close: { id: pending.id, status: "rejected" as const } } : {}), gpuOk: false, note: REJECT_NOTE };
    case "complaint":
      return { hold: "block", gpuOk: false, note: COMPLAINT_NOTE };
    case "instruction":
      return { hold: "none", gpuOk: gpu || gpuIn(active) };
    case "new_work":
      if (reading.go) return { hold: "none", startNow: true, ...(pending ? { close: { id: pending.id, status: "superseded" as const } } : {}), gpuOk: gpu };
      return { hold: "block", ...(pending ? { close: { id: pending.id, status: "superseded" as const } } : {}), gpuOk: gpu || gpuIn(active) };
    default:
      return { hold: "plan", gpuOk: gpuIn(active) };
  }
}

/** The line every proposal ends with (NOT_YET asks for it); the budget the user approves with it. */
export const BUDGET_ASK = 'End it with one line exactly like "Budget: GPU 30 min in total, longest run 20 min" (GPU 0 when the CPU is enough; no run longer than 50 min).';

/** The budget a proposal's text asks for: its Budget line, else no GPU and the default run cap. */
export function budgetIn(text: string): { gpu: number; runMax: number; said: boolean } {
  const m = /budget:\s*gpu\s*(\d{1,4})\s*min[^\n]*?longest\s+run\s*(\d{1,3})\s*min/i.exec(text);
  if (!m) return { gpu: 0, runMax: RUN_MAX_MINUTES, said: false };
  return { gpu: Math.min(GPU_MAX_MINUTES, Number(m[1])), runMax: Math.min(50, Math.max(1, Number(m[2]))), said: true };
}

/** Under a proposal: what the user approves along with it. */
export function contractLines(budget: { gpu: number; runMax: number }, reqs: readonly Pick<RequirementDraft, "what" | "quote" | "hard">[]): string {
  const b = `**Compute budget:** ${budget.gpu ? `GPU up to ${budget.gpu} min in total` : "no GPU (CPU only)"}, no run longer than ${budget.runMax} min. Going past it needs your OK.`;
  const hard = reqs.filter((r) => r.hard);
  const list = hard.length ? `**What you asked for** (checked before I call it done):\n${hard.map((r, i) => `${i + 1}. ${r.what} — “${cut(r.quote, 120)}”`).join("\n")}` : "";
  return [b, list].filter(Boolean).join("\n\n");
}

/** What the agent reads every step: the ledger and the budget. Not editable by it. */
export function contractSection(reqs: readonly Requirement[], active: Proposal | null, usedGpu: number | null): string {
  if (!reqs.length && !active) return "";
  const lines = reqs.filter((r) => r.status !== "dropped").map((r, i) => `${i + 1}. [${r.status}${r.hard ? "" : ", optional"}] ${r.what} — the user's words: "${cut(r.quote, 200)}"${r.evidence && !/^start:/.test(r.evidence) ? ` (${cut(r.evidence, 160)})` : ""}`);
  const budget = active
    ? `Compute budget of the approved plan: ${active.gpu_minutes ? `GPU ${active.gpu_minutes} min in total${usedGpu !== null ? `, ${usedGpu.toFixed(0)} used` : ""}` : "no GPU"}; no run longer than ${active.run_max_minutes} min. The run server refuses runs past it. To go beyond it, call finish and propose the extra, ending with a Budget line.`
    : "";
  return [
    lines.length ? `WHAT THE USER ASKED FOR (kept by the server; you can't change this list). Your work isn't done until every item not marked optional is met: the server checks the note before your finish counts.\n${lines.join("\n")}` : "",
    budget,
    lines.length ? "Make the deliverables as results come in (a figure as soon as there's a result to show; the written report in the note as soon as there's a finding), not only at the end. More compute on what's already done is a suggestion for the user, not a requirement." : "",
  ].filter(Boolean).join("\n\n");
}

// --- The finalize gate's mechanical checks: the note itself, never the agent's account of it.

export type NoteFacts = { figures: number; figureCells: number[]; reportWords: number };
type CellRow = { position: number; last_run: unknown; note_before?: string | null; note_after?: string | null };

/** What the note holds: figures (image or chart outputs of its cells' last runs) and written prose. */
export function noteFacts(noteText: string, cells: readonly CellRow[]): NoteFacts {
  let figures = 0;
  const figureCells: number[] = [];
  for (const c of cells) {
    const items = ((c.last_run as { outputs?: { items?: unknown } } | null)?.outputs?.items ?? []) as unknown;
    const n = Array.isArray(items) ? items.filter((i) => ["image", "chart"].includes(String((i as { kind?: unknown })?.kind))).length : 0;
    if (n) {
      figures += n;
      figureCells.push(c.position + 1);
    }
  }
  const prose = [noteText, ...cells.flatMap((c) => [c.note_before ?? "", c.note_after ?? ""])].join("\n");
  return { figures, figureCells, reportWords: words(prose) };
}

export type CheckResult = { id: string; what: string; pass: boolean | null; why: string };

/** Each open hard item checked against the note: pass, fail, or null (only the Referee can judge it). */
export function mechanicalChecks(reqs: readonly Requirement[], facts: NoteFacts): CheckResult[] {
  return reqs
    .filter((r) => r.hard && r.status !== "met" && r.status !== "dropped")
    .map((r) => {
      if (r.check_kind === "figure") {
        const pass = facts.figures >= r.min_count;
        return { id: r.id, what: r.what, pass, why: pass ? `${facts.figures} figure(s) in the note (cells ${facts.figureCells.join(", ")})` : `the note has ${facts.figures} figure(s); ${r.min_count} needed. Make them in cells that run and show them` };
      }
      if (r.check_kind === "report") {
        // Only prose written since the item was set counts: the user's own text in the note isn't a report.
        const added = facts.reportWords - startWords(r.evidence);
        const pass = added >= REPORT_MIN_WORDS;
        return { id: r.id, what: r.what, pass, why: pass ? `${added} words of write-up added to the note` : `${Math.max(0, added)} words of write-up added to the note; a report needs at least ${REPORT_MIN_WORDS}, written in the note (write_note) from the real outputs` };
      }
      return { id: r.id, what: r.what, pass: null, why: "for the Referee to judge" };
    });
}

/** Said to the agent when the server's check finds items missing (its finish wasn't taken). */
export function gateFeedback(failed: readonly CheckResult[], sendbacks: number): string {
  return [
    `SERVER CHECK ${sendbacks}/${MAX_SENDBACKS}: not done yet. Your finish wasn't taken, because the note doesn't yet have what the user asked for:`,
    failed.map((f) => `- ${f.what}: ${f.why}`).join("\n"),
    "Make exactly these, from the results already in the note. Don't start new experiments or new training runs for this. Then call finish again.",
  ].join("\n\n");
}

/** What the Referee is told on top of its rules when there's a ledger: the user's words are the bar. */
export function refereeContract(reqs: readonly Requirement[], checks: readonly CheckResult[]): string {
  const facts = checks.filter((c) => c.pass !== null).map((c) => `- ${c.what}: checked by the server, ${c.pass ? "present" : "MISSING"} (${c.why})`);
  return [
    `WHAT THE USER ASKED FOR, IN THEIR OWN WORDS (the bar for "done"):\n${reqs.filter((r) => r.status !== "dropped").map((r, i) => `${i + 1}. ${r.what}${r.hard ? "" : " (optional)"} — "${cut(r.quote, 300)}"`).join("\n")}`,
    facts.length ? `THE SERVER'S OWN CHECKS OF THE NOTE:\n${facts.join("\n")}` : "",
    "Judge first whether each of the user's items is truly met by the work and its real outputs. Reject when one isn't, and say which. A higher standard than the user asked for (more data, more seeds, a better score) is a suggestion for the user to decide on: put it in next, but don't reject for it alone.",
  ].filter(Boolean).join("\n\n");
}

/** When the send-backs are used up: said to the user, plainly, with what passed and what didn't. */
export function escalation(checks: readonly CheckResult[], refereeProblems: readonly string[]): string {
  const ok = checks.filter((c) => c.pass === true).map((c) => `- ✓ ${c.what}: ${c.why}`);
  const bad = checks.filter((c) => c.pass === false).map((c) => `- ✗ ${c.what}: ${c.why}`);
  return [
    `**Not finished after ${MAX_SENDBACKS} checks, so I've stopped here for you to decide.**`,
    [...ok, ...bad].join("\n"),
    refereeProblems.length ? `The Referee's remaining points:\n${refereeProblems.slice(0, 5).map((p) => `- ${p}`).join("\n")}` : "",
    "Tell me which to finish, or say it's fine as it is.",
  ].filter(Boolean).join("\n\n");
}

/** A report item's evidence starts as "start:N": the note's words when it was set. */
export const startEvidence = (n: number) => `start:${n}`;
const startWords = (evidence: string | null) => Number(/^start:(\d+)/.exec(evidence ?? "")?.[1] ?? 0);

function words(s: string): number {
  return (s.replace(/```[\s\S]*?```/g, " ").match(/[A-Za-z0-9][A-Za-z0-9'’.-]*/g) ?? []).length;
}

function cut(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n - 1)}…`;
}
