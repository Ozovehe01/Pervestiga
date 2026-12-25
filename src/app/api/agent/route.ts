// POST /api/agent — one step of the agent (everything sent in the Assistant comes here). Claude
// (lib/server/llm.ts) answers with the tool calls to make next (lib/ai/agent.ts); the browser makes
// them on the note (it owns the cells and runs the code) and sends the next step. Nothing here reads
// or writes the note. Same models and allowance as Fix and the seer.
//
// The live conversation (input.live): the first step is built from the request, the history and the
// note; every later step adds to the end of what the browser sends back (Claude's own turns, kept
// unchanged, and a tool_result for each of its calls), so Claude keeps its reasoning from step to
// step and reads all but the newest part from the prompt cache. Old apps send `steps` instead: the
// request is rebuilt from them each time.
import { NextResponse } from "next/server";
import { agentMessages, agentRequest, cutNativeReply, liveAnswer, parseAgentReply, QUIET_NOTE, QUIET_STEPS, quietSteps, readNativeReply, rulesFor, salvageAgentReply, toolsFor, type LiveMessage } from "@/lib/ai/agent";
import { AGENT_STYLE, ASSISTANT_LONG } from "@/config/app";
import { CHECK, askModel, modelFrom, toClaude, type ClaudeChat } from "@/lib/server/llm";
import { readBody, requireSession, type Session } from "@/lib/server/session";
import { askBlock, askIn, withoutAsk } from "@/lib/ai/ask";
import { NOT_YET, TEXT_RULES, changesNote, proposalReply, readTextAsk, startsWork, withoutReplaceNote } from "@/lib/ai/proposal";
import { asksGo, withoutGo } from "@/lib/ai/steer";
import { BUDGET_ASK, INTENT_RULES, MAX_SENDBACKS, budgetIn, contractLines, contractSection, decide, escalation, gateFeedback, intentQuestion, mechanicalChecks, readIntent, refereeContract, type CheckResult, type Decision, type Reading } from "@/lib/ai/contract";
import { NO_CONTRACT, applyDecision, loadContract, readFacts, recordGate, saveProposal, type Contract } from "@/lib/server/contract";
import type { AgentReply } from "@/lib/ai/agent";
import { REFEREE_ASK_RULES, REFEREE_RULES, MAX_REFEREE_ROUNDS, MENTOR_RULES, RESEARCH_RULES, REVIEW_ROUNDS, refereeDigest, refereeFeedback, refereeLine, refereeQuestion, refereeRounds, isSerious, readReferee, readStandards, researchLine, researchQuestion, standardsIn, type RefereeVerdict, type Standards } from "@/lib/ai/referee";
import { computerMemory } from "@/lib/ai/agent-computer";
import { editMemory, memorySection } from "@/lib/ai/memory";
import { agentStatus } from "@/lib/server/agent-status";
import { memoryWithStandards, readMemory, saveStandards, updateMemory } from "@/lib/server/memory";

/** The calls the server answers itself, in the same step: the app never sees them. */
// ask_coach: the same tool before its rename (2026-12-12), still sent by apps not yet reloaded.
const SERVER_TOOLS = new Set(["ask_referee", "ask_coach", "update_memory"]);
import type { z } from "zod";

type AgentInput = z.infer<typeof agentRequest>;

export const runtime = "nodejs";
export const maxDuration = 300; // a long answer comes in batches (ASSISTANT_LONG)

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const input = await readBody(request, (v) => agentRequest.safeParse(v));
  if (input instanceof NextResponse) return input;
  const first = input.live ? !input.transcript?.length : !input.steps.length;
  const ctx = await contractStep(session, input, first);
  const res = await step(request, session, input, ctx);
  // What the server adds to every answered step: replace_note held unless asked for, and on a
  // request's first step whether the user agreed to GPU use (the app sends it with the runs it starts).
  const reply = await replyOf(res);
  if (!reply) return res;
  let out: AgentReply & { turns?: unknown[]; gpuOk?: boolean } = reply;
  const held = withoutReplaceNote(reply);
  if (held) {
    const check = await replyOf(await askModel(session, "haiku", "agent", [{ role: "system", content: TEXT_RULES }, { role: "user", content: input.request }], readTextAsk, CHECK));
    if (!(check as { yes?: boolean } | null)?.yes) out = held;
  }
  if (first) out = { ...out, gpuOk: ctx.decision.gpuOk };
  // What the user wrote while it works can allow a GPU; it never takes back what they allowed before.
  else if (ctx.decision.gpuOk) out = { ...out, gpuOk: true };
  // The work is agreed and under way: a "say go" beside it would leave the user answering nothing.
  if (out.calls.length && asksGo(out.message)) out = { ...out, message: withoutGo(out.message) };
  // The app on a computer keeps the note's memory itself: what was researched goes there with the answer.
  if (ctx.standards) out = { ...out, standards: ctx.standards };
  if (ctx.memory) out = { ...out, memory: ctx.memory };
  return out === reply ? res : NextResponse.json(out);
}

/** What the server decided about the request (lib/ai/contract.ts), and the contract it works under. */
type ContractCtx = { contract: Contract; reading: Reading | null; decision: Decision; said: string; /** What the Referee researched in this step, when the app keeps it (input.computer). */ standards?: string; /** The memory as this step left it, when the app keeps it (input.keeps). */ memory?: string };

/**
 * The contract for this step. On a request's first step the user's message is read by a small model
 * against what it answers (the pending proposal, the last answer, the open items) and the decision
 * is applied: an approval is bound to its proposal, a rejected one closed, new items added. Later
 * steps only read the contract (for the agent's list and the finalize gate).
 */
async function contractStep(session: Session, input: AgentInput, first: boolean): Promise<ContractCtx> {
  const before = await loadContract(session, input.noteId);
  const wrote = input.said?.join("\n\n");
  if (!first && !wrote) return { contract: before, reading: null, decision: { hold: "none", gpuOk: false }, said: "" };
  const open = before.reqs.filter((r) => r.status !== "met" && r.status !== "dropped");
  const ask = () => askModel(session, "haiku", "agent", [{ role: "system", content: INTENT_RULES }, { role: "user", content: intentQuestion(input.history, before.pending, open, first ? input.request : wrote!) }], readIntent, INTENT_STYLE);
  // Once more when it can't be read; then the request is held as before (anything that plans is proposed).
  const reading = ((await replyOf(await ask())) as unknown as Reading | null) ?? ((await replyOf(await ask())) as unknown as Reading | null);
  if (!reading) console.warn("intent: not read; holding the request");
  else console.info("intent", reading.intent, reading.confidence, reading.requirements.length);
  // Written while it works: what it allows and adds counts at once, and the work isn't held again (the agent has the words themselves).
  const decision: Decision = first ? decide(reading, before.pending, before.active) : { hold: "none", gpuOk: !!reading?.gpu && (reading.intent === "approve" || reading.intent === "instruction" || reading.intent === "change" || reading.go) };
  const said = await applyDecision(session, input.noteId, before, decision, reading);
  const contract = input.noteId && (decision.approve || decision.close || decision.startNow || reading?.requirements.length || said) ? await loadContract(session, input.noteId) : before;
  return { contract, reading, decision, said };
}

/** How the user's message is read: a small model, quick, a short JSON answer. */
const INTENT_STYLE = { effort: "low", maxTokens: 1_200, timeoutMs: 20_000, uncounted: true } as const;

/** One step: Claude's answer, or the proposal for new work the user hasn't agreed to. */
async function step(request: Request, session: Session, input: AgentInput, ctx: ContractCtx = { contract: NO_CONTRACT, reading: null, decision: { hold: "plan", gpuOk: false }, said: "" }): Promise<Response> {
  const read = (content: string) => parseAgentReply(input.language, content);
  /** Whether the first step is held as a proposal, from what the user's message means (ctx.decision.hold). */
  const isNewWork = async (reply: AgentReply) => (ctx.decision.hold === "block" ? startsWork(reply) || changesNote(reply) : startsWork(reply) || (asksGo(reply.message) && changesNote(reply)));
  /** The proposal the user reads, with the budget and the items they approve with it; saved, so their answer binds to it. */
  const propose = async (text: string, plan: readonly string[] | undefined) => {
    const budget = budgetIn(text);
    const drafts = ctx.reading?.requirements ?? [];
    const carried = ctx.contract.reqs.filter((r) => r.status !== "met" && r.status !== "dropped").map((r) => ({ what: r.what, quote: r.quote, hard: r.hard }));
    const lines = contractLines(budget, [...carried, ...drafts.filter((d) => !carried.some((c) => c.quote === d.quote))]);
    // Its question for the user (lib/ai/ask.ts) stays last, after the terms, where the panel reads it.
    const asked = askIn(text);
    const body = withoutAsk(text).replace(/^.*budget:\s*gpu.*$/im, "").trim();
    const out = proposalReply([body, lines, asked && askBlock(asked)].filter(Boolean).join("\n\n"), plan);
    await saveProposal(session, input.noteId, ctx.contract, body, budget, drafts);
    return NextResponse.json(out);
  };
  // The first step of a request the user hasn't approved: work is proposed first (lib/ai/contract.ts decides).
  const ask = ctx.decision.hold !== "none" && (input.live ? !input.transcript?.length : !input.steps.length);
  if (!input.live) {
    // Native tool calling: the model acts through the tools (toolsFor), never JSON in its text.
    const first = await askModel(session, modelFrom(request), "agent", agentMessages(input), read, AGENT_STYLE, { ...ASSISTANT_LONG, salvage: salvageAgentReply }, {
      tools: toolsFor(input),
      read: (content, calls) => readNativeReply(input.language, content, calls),
      cut: cutNativeReply,
    });
    if (!ask) return first;
    const reply = await replyOf(first);
    // Older apps: what it wrote becomes the proposal (its calls aren't made).
    return reply && (await isNewWork(reply)) ? propose(reply.message, reply.plan) : first;
  }
  const before = input.transcript ?? [];
  const added: LiveMessage[] = [];
  if (!before.length) added.push(...(toClaude(agentMessages({ ...input, steps: [] })).messages as unknown as LiveMessage[]));
  else {
    const answer = liveAnswer(before.at(-1), input.results ?? [], input.notes ?? []);
    if (answer) added.push(answer);
  }
  const t0 = Date.now();
  // This experiment's memory (lib/ai/memory.ts), read on every step so an edit shows at once. It holds
  // the Referee's standards card once researched: the agent aims at it, the Referee grades against it.
  // On the user's computer it is a file in the note's folder, and the app sends it; so does the phone for a note on it alone.
  const memory = input.computer ? (input.computer.memory ?? null) : input.keeps ? (input.keeps.memory ?? null) : await readMemory(session, input.noteId);
  /** Whether what is learned of this note has somewhere to stay. */
  const lasting = !!(input.noteId || input.computer || input.keeps);
  // Whether this request may use a GPU, said up front: runs it made without knowing were refused
  // ("the user hasn't agreed to GPU use") and cost a step each. Fixed for the request, so the
  // system prompt stays the same from step to step (and cached).
  const { contract } = ctx;
  const gpuOk = ctx.decision.gpuOk || !!input.gpuOk || (!!contract.active && contract.active.gpu_minutes > 0);
  const gpu = gpuOk
    ? "GPU for this request: the user agreed, within the plan's budget below. Use one where it helps."
    : "GPU for this request: not agreed. Write the server code for the CPU (# gpu: none); if the work truly needs a GPU, call finish and propose it, ending with a Budget line (GPU minutes in total, longest run).";
  const system = [rulesFor(input), gpu, contractSection(contract.reqs, contract.active, contract.used), ctx.decision.note ?? "", ctx.said, input.computer ? computerMemory(memory) : memorySection(memory)].filter(Boolean).join("\n\n");
  // The finalize gate applies while an approved plan has open items the user plainly asked for.
  const gated = () => !!contract.owner && contract.owner.status === "approved" && contract.reqs.some((r) => r.hard && r.status !== "met" && r.status !== "dropped");
  let standards = standardsIn(memory);
  let researched = false;
  /** The Referee's words where the note is a folder: what was saved is a file there, not in the lab. */
  const here = (text: string) => (input.computer ? text.replaceAll("from /lab", "from its file") : text);
  const elapsed = () => Date.now() - t0;
  const ask1 = (messages: LiveMessage[], kept: LiveMessage[]) =>
    askModel(session, modelFrom(request), "agent", { system, messages } as unknown as ClaudeChat, read, AGENT_STYLE, undefined, {
      tools: toolsFor(input),
      read: (content, calls, turn) => ({ ...readNativeReply(input.language, content, calls), turns: [...kept, { role: "assistant", content: turn }] }),
      // Cut off: its unfinished turn isn't kept (its calls were never whole); what was asked is.
      cut: (content) => ({ ...cutNativeReply(content), turns: kept }),
    });
  // Where it stands, at each step: the step, and the AI requests and GPU runs left today.
  const quiet = quietSteps(before);
  const status = [await agentStatus(session, before.filter((m) => m.role === "assistant").length + 1), quiet > 0 && quiet % QUIET_STEPS === 0 ? QUIET_NOTE : ""].filter(Boolean).join("\n");
  const last = added.at(-1);
  // The first step's messages come from toClaude, whose content may be plain text.
  if (last?.role === "user") {
    const content: unknown = last.content;
    last.content = Array.isArray(content) ? [...content, { type: "text", text: status }] : ([{ type: "text", text: `${String(content)}\n\n${status}` }] as typeof last.content);
  }
  const first = await ask1([...before, ...added], added);
  // After each answer, before it goes back to the app: the calls the server answers itself (ask_referee,
  // update_memory) are made here and Claude goes on; and serious work (it ran code or planned) isn't
  // finished until the Referee accepts it (lib/ai/referee.ts). Within the step's time (maxDuration).
  // The Referee's research: the world's standard for the task, from pages it found and opened (Opus,
  // web search and fetch). Once per experiment: kept in its memory, where the user can correct it.
  const research = async (all: LiveMessage[], shown: string[]): Promise<void> => {
    researched = true;
    const found = (await replyOf(
      await askModel(session, "sonnet", "agent", { system: RESEARCH_RULES, messages: [{ role: "user", content: researchQuestion(input.request, all) }] } as unknown as ClaudeChat, () => null, RESEARCH_STYLE, undefined, {
        tools: [],
        read: (content, _calls, turn) => readStandards(content, turn),
        cut: () => null,
      }),
    )) as unknown as Standards | null;
    if (!found) {
      console.warn("referee research: no sourced standard");
      return;
    }
    standards = found.card;
    const kept = input.computer ? !!(ctx.standards = found.card) : input.keeps ? !!(ctx.memory = memoryWithStandards(ctx.memory ?? memory, found.card) ?? ctx.memory) : await saveStandards(session, input.noteId, found.card);
    const target = /^- Target here: (.*)$/m.exec(found.card)?.[1] ?? "";
    shown.push(researchLine({ lookups: found.lookups, kept, target, sources: found.sources }));
  };
  /**
   * The finalize gate: the agent's finish is a request. The server checks the note for what the user
   * asked for (figures, a written report), then the Referee judges the rest against the user's own
   * words, reading the work and the note, not the agent's account. At most MAX_SENDBACKS send-backs
   * for the whole plan, then the user decides. Returns the final answer, or feedback to keep working.
   */
  const finalizeGate = async (all: LiveMessage[], reply: AgentReply & { turns?: unknown[] }, shown: string[]): Promise<{ final?: Response; feedback: string }> => {
    const owner = contract.owner!;
    const reqs = contract.reqs;
    const facts = input.noteId ? await readFacts(session, input.noteId) : null;
    const checks: CheckResult[] = facts ? mechanicalChecks(reqs, facts) : reqs.filter((r) => r.hard && r.status !== "met" && r.status !== "dropped").map((r) => ({ id: r.id, what: r.what, pass: null, why: "the note couldn't be read" }));
    const finalWith = (extra: string[]) => NextResponse.json({ ...reply, message: [...shown, reply.message, ...extra].filter(Boolean).join("\n\n") });
    const failed = checks.filter((c) => c.pass === false);
    if (failed.length) {
      if (owner.sendbacks >= MAX_SENDBACKS) {
        await recordGate(session, owner, checks, "escalated");
        return { final: finalWith([escalation(checks, [])]), feedback: "" };
      }
      await recordGate(session, owner, checks, "sent_back");
      shown.push(`**Server check ${owner.sendbacks}/${MAX_SENDBACKS} · not done yet.** Missing: ${failed.map((f) => f.what).join("; ")}.`);
      return { feedback: gateFeedback(failed, owner.sendbacks) };
    }
    // Mechanical checks passed; only invoke the Referee when the work is complex enough to need grading.
    if (!isSerious(all, input.request)) {
      await recordGate(session, owner, checks, "done");
      return { final: finalWith([]), feedback: "" };
    }
    if (!standards && !researched && elapsed() < 60_000) await research(all, shown);
    const mentor = owner.sendbacks >= REVIEW_ROUNDS - 1;
    const noteText = facts?.text ? `\n\nTHE NOTE'S TEXT NOW (where the report is written):\n${facts.text.length > 12_000 ? `${facts.text.slice(0, 4_000)}\n…[cut]…\n${facts.text.slice(-8_000)}` : facts.text}` : "";
    const chat = {
      system: mentor ? `${REFEREE_RULES}\n${MENTOR_RULES}` : REFEREE_RULES,
      messages: [{ role: "user", content: `${refereeDigest(input.request, all, "(The agent's own account isn't shown: judge the work, its real outputs and the note.)")}${noteText}\n\n${refereeContract(reqs, checks)}${standards ? `\n\nTHE STANDARD (researched on the web, with its sources; advisory unless the user asked for it):\n${standards}` : ""}` }],
    } as unknown as ClaudeChat;
    const review = async () => (await replyOf(await askModel(session, "sonnet", "agent", chat, readReferee, REFEREE_STYLE))) as unknown as RefereeVerdict | null;
    const v = (await review()) ?? (elapsed() < 170_000 ? await review() : null);
    if (!v) {
      console.warn("referee: no verdict at the gate");
      return { final: finalWith(["**Referee · couldn't review this time.** The server's own checks passed; ask again to have it reviewed. It isn't marked done until then."]), feedback: "" };
    }
    if (v.verdict === "accept") {
      await recordGate(session, owner, checks, "done");
      return { final: finalWith([refereeLine(v, false)]), feedback: "" };
    }
    if (owner.sendbacks >= MAX_SENDBACKS) {
      await recordGate(session, owner, checks, "escalated");
      return { final: finalWith([refereeLine(v, true), escalation(checks, v.problems)]), feedback: "" };
    }
    await recordGate(session, owner, checks, "sent_back");
    shown.push(refereeLine(v, false, mentor));
    return { feedback: `${here(refereeFeedback(v, owner.sendbacks))}\n\nThis is send-back ${owner.sendbacks} of ${MAX_SENDBACKS} for the whole plan. Stay within the approved budget; a higher standard than the user asked for is theirs to decide (say it in your answer), not a reason for new training runs.` };
  };
  const refereed = async (res: Response): Promise<Response> => {
    let asked = added;
    let current = res;
    const shown: string[] = [];
    let round = refereeRounds(before);
    for (let hop = 0; hop < 10; hop++) {
      const reply = await replyOf(current);
      const turn = reply?.turns?.at(-1) as LiveMessage | undefined;
      const uses = turn?.role === "assistant" ? turn.content.filter((b) => b.type === "tool_use" && typeof b.id === "string") : [];
      const done = () => (shown.length && reply ? NextResponse.json({ ...reply, message: [...shown, reply.message].filter(Boolean).join("\n\n") }) : current);
      if (!reply || !turn) return done();
      const late = Date.now() - t0 > 170_000;
      const all = [...before, ...asked, turn];
      // It's ending: finish (with its to-do list ticked off in the same turn, or not), or an answer with no calls.
      const ends = !reply.calls.length && uses.every((b) => b.name === "finish" || b.name === "set_plan") && (reply.finished || !uses.length);
      let results: { id: string; text: string }[] | null = null;
      if (uses.some((b) => SERVER_TOOLS.has(String(b.name))) && !late) {
        results = [];
        for (const b of uses) {
          const args = (b.input ?? {}) as Record<string, unknown>;
          if (b.name === "update_memory") {
            let said: string;
            if (input.keeps) {
              const edit = editMemory(ctx.memory ?? memory, String(args.add ?? ""), String(args.remove ?? ""));
              if (edit.text !== null) ctx.memory = edit.text;
              said = edit.said;
            } else said = await updateMemory(session, input.noteId, String(args.add ?? ""), String(args.remove ?? ""));
            results.push({ id: String(b.id), text: said });
            if (/^(Added|Removed)/.test(said)) shown.push(`**Memory updated.** ${String(args.add ?? "").trim() || `Removed: ${String(args.remove ?? "").trim()}`}`);
          } else if (b.name === "ask_referee" || b.name === "ask_coach") {
            const q = String(args.question ?? "").trim();
            const a = await replyOf(
              await askModel(session, "sonnet", "agent", { system: REFEREE_ASK_RULES, messages: [{ role: "user", content: `${refereeQuestion(input.request, all, q)}${standards ? `\n\nTHE STANDARD YOU RESEARCHED EARLIER:\n${standards}` : ""}` }] } as unknown as ClaudeChat, (c) => ({ text: c }), REFEREE_STYLE, undefined, {
                tools: [],
                read: (content) => ({ text: content }),
                cut: (content) => ({ text: content }),
              }),
            );
            const text = (a as unknown as { text?: string } | null)?.text?.trim() || "The Referee couldn't answer this time; go on with your best judgement.";
            results.push({ id: String(b.id), text: `REFEREE ANSWER: ${text}` });
            shown.push(`**Asked the Referee:** ${q}\n\n> ${text.slice(0, 700).replace(/\n+/g, "\n> ")}${text.length > 700 ? "…" : ""}`);
          } else results.push({ id: String(b.id), text: "Not run: ask_referee and update_memory were answered on their own in this step. Make this call again in your next step." });
        }
      } else if (ends && budgetIn(reply.message).said && lasting) {
        // It asks for more compute (its answer ends with a Budget line): that's a proposal for the user.
        return propose([...shown, reply.message].filter(Boolean).join("\n\n"), undefined);
      } else if (ends && askIn(reply.message)) {
        // It stops to ask the user a decision only they can make: not a claim of done, so nothing is
        // graded; the contract stays open and the check comes at its real finish.
        return done();
      } else if (ends && gated() && late) {
        // No time left in this step to check: its finish waits for the check at the next step.
        const wait = "Not taken yet: the server checks your work against what the user asked for first. Call finish again with your final answer.";
        const held: LiveMessage = { role: "user", content: uses.length ? uses.map((b) => ({ type: "tool_result", tool_use_id: b.id, content: b.name === "finish" ? wait : "Plan noted." })) : [{ type: "text", text: wait }] };
        return NextResponse.json({ ...reply, calls: [], finished: false, message: [...shown, reply.message].filter(Boolean).join("\n\n"), turns: [...asked, turn, held] });
      } else if (ends && gated()) {
        const gate = await finalizeGate(all, reply, shown);
        if (gate.final) return gate.final;
        results = uses.length ? uses.map((b) => ({ id: String(b.id), text: b.name === "finish" ? gate.feedback : "Plan noted." })) : [{ id: "", text: gate.feedback }];
      } else if (ends && isSerious(all, input.request) && !late && round < MAX_REFEREE_ROUNDS) {
        const mentor = round >= REVIEW_ROUNDS;
        // The standard first, when it isn't known yet and there's time for the research and the grade.
        if (!standards && !researched && elapsed() < 60_000) await research(all, shown);
        const chat = {
          system: mentor ? `${REFEREE_RULES}\n${MENTOR_RULES}` : REFEREE_RULES,
          messages: [{ role: "user", content: `${refereeDigest(input.request, all, reply.message)}${standards ? `\n\nTHE STANDARD (researched on the web, with its sources):\n${standards}` : "\n\n(No standard researched yet: find it yourself first.)"}` }],
        } as unknown as ClaudeChat;
        // With the standard in hand the grade needs no web (faster, and it can't drift); without it,
        // the Referee searches for itself.
        const review = async () =>
          (await replyOf(
            standards
              ? await askModel(session, "sonnet", "agent", chat, readReferee, REFEREE_STYLE)
              : await askModel(session, "sonnet", "agent", chat, readReferee, REFEREE_STYLE, undefined, { tools: [], read: (content) => readReferee(content), cut: () => null }),
          )) as unknown as RefereeVerdict | null;
        // Once more when the first review can't be read (or failed), if there's time for it.
        const v = (await review()) ?? (elapsed() < 170_000 ? await review() : null);
        if (!v) {
          // Said, not hidden: the work stands, but unreviewed.
          console.warn("referee: no verdict");
          return NextResponse.json({ ...reply, message: [...shown, reply.message, "**Referee · couldn't review this time.** Ask again to have it reviewed."].filter(Boolean).join("\n\n") });
        }
        if (v.verdict === "accept") {
          return NextResponse.json({ ...reply, message: [...shown, reply.message, refereeLine(v, false)].filter(Boolean).join("\n\n") });
        }
        round++;
        const feedback = here(refereeFeedback(v, round));
        // Every call in the turn is answered: the finish with the review, the to-do list as noted.
        results = uses.length ? uses.map((b) => ({ id: String(b.id), text: b.name === "finish" ? feedback : "Plan noted." })) : [{ id: "", text: feedback }];
        shown.push(refereeLine(v, false, mentor));
      } else if (ends && round >= MAX_REFEREE_ROUNDS && isSerious(all, input.request)) {
        return NextResponse.json({ ...reply, message: [...shown, reply.message, `**Referee · still short after ${MAX_REFEREE_ROUNDS} rounds.** The last review's problems are above.`].filter(Boolean).join("\n\n") });
      }
      if (!results && !standards && !researched && lasting && !late && elapsed() < 90_000 && isSerious(all, input.request) && !ends) {
        // Serious work has started: the Referee researches the standard now, so the agent aims at it
        // from the start (it reads it in its memory from the next step) and the grade can come fast.
        await research(all, shown);
        return done();
      }
      if (!results) return done();
      // Answered here: Claude reads the results and goes on in the same step.
      // An answer with no calls gets the review as the user's next message.
      const answer: LiveMessage = { role: "user", content: results.map((r) => (r.id ? { type: "tool_result", tool_use_id: r.id, content: r.text } : { type: "text", text: r.text })) };
      asked = [...asked, turn, answer];
      if (elapsed() > 200_000) {
        // No time left in this step for the agent's next turn: the app sends the next step, and the
        // agent reads what it was answered (a review, the Referee's word) there.
        return NextResponse.json({ ...reply, calls: [], finished: false, message: [...shown, reply.message].filter(Boolean).join("\n\n"), turns: asked });
      }
      const next = await ask1([...before, ...asked], asked);
      if (!next.ok) return res;
      current = next;
    }
    const last = await replyOf(current);
    return last && shown.length ? NextResponse.json({ ...last, message: [...shown, last.message].filter(Boolean).join("\n\n") }) : current;
  };
  if (!ask) return refereed(first);
  const reply = await replyOf(first);
  if (!reply || !(await isNewWork(reply))) return refereed(first);
  // It planned work the user hasn't agreed to: none of its calls are made, and it writes its proposal instead.
  const turn = reply.turns?.at(-1) as LiveMessage | undefined;
  if (turn?.role !== "assistant") return propose(reply.message, reply.plan);
  const calls = turn.content.filter((b) => b.type === "tool_use" && typeof b.id === "string");
  const notYet = `${NOT_YET} ${BUDGET_ASK}`;
  const answer: LiveMessage = { role: "user", content: calls.length ? calls.map((b) => ({ type: "tool_result", tool_use_id: b.id, content: notYet })) : [{ type: "text", text: notYet }] };
  const asked = [...added, turn, answer];
  const second = await replyOf(await ask1([...before, ...asked], asked));
  return propose(second?.message || reply.message, reply.plan);
}

/** How the Referee answers: the strongest model, thinking hard, within a step's time. */
const REFEREE_STYLE = { effort: "high", maxTokens: 12_000, timeoutMs: 110_000, heavy: true } as const;
/** How the Referee researches the standard: several searches and pages, so more time and room. */
const RESEARCH_STYLE = { effort: "high", maxTokens: 16_000, timeoutMs: 120_000, heavy: true } as const;

/** The agent's reply in a response, or null when the response is an error (it's sent as it is). */
async function replyOf(response: Response): Promise<(AgentReply & { turns?: unknown[] }) | null> {
  if (!response.ok) return null;
  return (await response.clone().json()) as AgentReply & { turns?: unknown[] };
}
