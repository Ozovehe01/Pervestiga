// Server-side only: the one way an API route asks the AI (Fix, the Assistant, the seer). Everyone
// uses Pervestiga's own Claude account (ANTHROPIC_API_KEY on the server) through the Anthropic SDK,
// on the model they picked (Sonnet or Haiku, config/app.ts AI). Each account gets AI.perDay answers
// a day and AI.creditsPerMonth credits a month: the database keeps both (ai_check before asking,
// ai_spent with the answer's real cost after it came back, so a failed request never counts).
// Prompts and answers are never logged.
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { AI, FIX_LIMITS, type AiModel } from "@/config/app";
import { FriendlyError, type ErrorAction } from "../ui/user-message";
import { apiError, jsonError, type Session } from "./session";
import type { ChatMessage, NativeToolCall } from "./llm-types";
import { askOpenRouter, OpenRouterError, openRouterKey, pruneRevokedOpenRouterKey } from "./openrouter";
export type { ChatMessage, NativeToolCall };

const TIMEOUT_MS = 50_000;

/**
 * Native tool calling (the Assistant): the model acts through `tools` instead of writing JSON in its
 * text, so a call can't be lost in prose, cut into unreadable JSON, or shown raw. `read` gets the
 * text it wrote and the calls it made. `cut` reads a reply that stopped at the length limit.
 * `tools` are in the chat-function shape the agent defines them in ({type:"function", function:{…}}).
 */
export type NativeTools<T> = { tools: readonly unknown[]; read: (content: string, calls: NativeToolCall[], turn: ClaudeTurn) => T; cut: (content: string) => T };

/** Claude's own reply, block by block (thinking, text, tool calls), as it goes back to it unchanged in the next request. */
export type ClaudeTurn = Anthropic.Beta.BetaContentBlockParam[];
/** A conversation already in Claude's shape (the agent's transcript). */
export type ClaudeChat = { system: string; messages: Anthropic.Beta.BetaMessageParam[] };

/** How the model answers: Fix wants a short exact fix; the Assistant thinks a little more. */
type ModelStyle = {
  readonly effort: "low" | "medium" | "high";
  readonly maxTokens: number;
  readonly timeoutMs?: number;
  /** Not counted against the user's daily requests (the app's own small checks). */
  readonly uncounted?: boolean;
  /** Asked of AI.refereeModel instead (the Referee), at twice Sonnet's rates. */
  readonly heavy?: boolean;
};
const EXACT: ModelStyle = { effort: "low", maxTokens: FIX_LIMITS.maxReplyTokens };
/** A one-word check the app makes for itself (the Assistant's "do it now or propose first"): short, and not counted. */
export const CHECK: ModelStyle = { effort: "low", maxTokens: 50, timeoutMs: 20_000, uncounted: true };

/** The model the request asked for (the X-Pervestiga-Model header: "sonnet", "haiku", or "glm"), else the default. */
export function modelFrom(request: Request): AiModel {
  const asked = request.headers.get("x-pervestiga-model");
  return asked && asked in AI.models ? (asked as AiModel) : AI.defaultModel;
}

/** Said when the daily allowance couldn't be checked: nothing is asked until it can be. */
export const ALLOWANCE_UNCHECKED = "Couldn't check your AI allowance just now, so nothing was sent. Try again in a moment.";

/** A second try is only made with at least this much of the request's time left. */
const RETRY_MIN_MS = 15_000;

/** Said when the server has no Claude key yet (ANTHROPIC_API_KEY in Vercel). */
const NOT_SET_UP = "The AI isn't set up on the server yet. Running cells works as usual.";
/** Said when the user picked GLM 5.3 without connecting OpenRouter first. */
export const OPENROUTER_NEEDED = "Connect OpenRouter to use GLM 5.3 for free (no Pervestiga credits used).";
/** Said when OpenRouter refused the user's stored key (revoked on OpenRouter). */
export const OPENROUTER_REVOKED = "Your OpenRouter connection was revoked. Connect OpenRouter again to keep using GLM 5.3.";
/** Said when the user's OpenRouter free-tier quota is temporarily rate-limited. */
export const OPENROUTER_RATE_LIMITED = "OpenRouter’s free tier is busy or at its daily limit right now. Try again in a moment, or switch back to Sonnet or Haiku.";

let client: Anthropic | null = null;
/** The one client, made on first use; null without a key. The SDK retries a dropped connection, 429 and 5xx once itself. */
/** An error's text with the server's AI key taken out (the SDK can quote it, a broken header for one). */
export function redacted(e: unknown): string {
  let text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  const parts = (process.env.ANTHROPIC_API_KEY ?? "").split(/\s+/).filter((p) => p.length >= 6);
  for (const p of parts) text = text.split(p).join("[key]");
  return text.replace(/sk-(?:ant|or)-[\w-]+/g, "[key]");
}

function claude(): Anthropic | null {
  // Without any whitespace: a key never holds any, and one pasted with line breaks (even inside it)
  // is otherwise an invalid header and every request fails.
  const apiKey = process.env.ANTHROPIC_API_KEY?.replace(/\s+/g, "");
  if (!apiKey) return null;
  // fetch is looked up on each request (tests stand in for it).
  client ??= new Anthropic({ apiKey, maxRetries: 1, fetch: (url, init) => globalThis.fetch(url, init) });
  return client;
}

/** When a limit frees up, in words. */
function inWords(seconds: number): string {
  const mins = Math.max(1, Math.ceil(seconds / 60));
  if (mins >= 36 * 60) return `${Math.round(mins / 1440)} days`;
  return mins >= 90 ? `about ${Math.round(mins / 60)} hours` : mins >= 60 ? "about an hour" : `${mins} minute${mins === 1 ? "" : "s"}`;
}

const AI_MAX_CONCURRENT = 3;

/** The allowance that's used up, said plainly with when it comes back. */
export function limitMessage(waitSeconds: number, why: "day" | "month" | "concurrent" = "day"): string {
  if (why === "concurrent") return "You already have a few AI requests going at once. Wait a moment and try again.";
  return why === "month"
    ? `You've used this month's ${AI.creditsPerMonth.toLocaleString("en")} AI credits. They renew in ${inWords(waitSeconds)}. Running cells yourself works as usual.`
    : `You've used today's ${AI.perDay} AI requests. The next one frees up in ${inWords(waitSeconds)}. Running cells yourself works as usual.`;
}

const isMissingRpc = (err: unknown) => {
  const code = (err as { code?: unknown } | null)?.code;
  return code === "42883" || code === "PGRST202";
};

/**
 * Whether the caller may ask now: reserves an in-flight lease (ai_claim) when `reserve` is true so
 * concurrent requests can't race past the daily/monthly allowance. Falls back to ai_check only if
 * ai_claim isn't deployed yet; any real DB fault fails closed.
 */
async function allowance(session: Session, reserve = true): Promise<{ blocked: NextResponse; exhausted?: { why: "day" | "month"; wait: number } } | { claim: string | null }> {
  let r = await Promise.resolve(
    reserve
      ? session.db.rpc("ai_claim", { per_day: AI.perDay, per_month: AI.creditsPerMonth, max_concurrent: AI_MAX_CONCURRENT })
      : session.db.rpc("ai_check", { per_day: AI.perDay, per_month: AI.creditsPerMonth }),
  ).catch((e: unknown) => ({ data: null, error: e }));
  if (reserve && r.error && isMissingRpc(r.error)) {
    r = await Promise.resolve(session.db.rpc("ai_check", { per_day: AI.perDay, per_month: AI.creditsPerMonth })).catch((e: unknown) => ({ data: null, error: e }));
  }
  if (r.error || !r.data) {
    console.error("ai_check failed", r.error ?? "no answer");
    return { blocked: jsonError(503, ALLOWANCE_UNCHECKED) };
  }
  const d = r.data as { wait?: unknown; why?: unknown; claim?: unknown };
  const wait = typeof d.wait === "number" ? d.wait : 0;
  if (wait > 0) {
    const why = d.why === "month" ? "month" : d.why === "concurrent" ? "concurrent" : "day";
    if (why === "day" || why === "month") {
      return { blocked: jsonError(429, limitMessage(wait, why), wait, "openrouter"), exhausted: { why, wait } };
    }
    return { blocked: jsonError(429, limitMessage(wait, why), wait) };
  }
  return { claim: typeof d.claim === "string" ? d.claim : null };
}

/** Releases an in-flight AI lease; best-effort (leases also auto-expire after 5 minutes). */
const released = (session: Session, claim: string | null) =>
  claim ? Promise.resolve(session.db.rpc("ai_release", { claim_id: claim })).catch(() => null) : Promise.resolve(null);

/** What Claude charged for one answer, in credits (US cents), from its token counts. Haiku's price is five times as much past 100k input tokens. */
export function creditsFor(model: AiModel, usage: Partial<Record<"input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens", number | null>> & { server_tool_use?: { web_search_requests?: number | null } | null }): number {
  const n = (k: "input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens") => usage[k] ?? 0;
  const [inp, out, write, read] = AI.prices[model];
  const prompt = n("input_tokens") + n("cache_creation_input_tokens") + n("cache_read_input_tokens");
  const x = model === "haiku" && prompt > 100_000 ? 5 : 1;
  // A web search costs US$10 per 1,000 (one credit each); reading a page costs only its tokens.
  const searches = usage.server_tool_use?.web_search_requests ?? 0;
  const dollars = (x * (n("input_tokens") * inp + n("output_tokens") * out + n("cache_creation_input_tokens") * write + n("cache_read_input_tokens") * read)) / 1e6 + searches * 0.01;
  return Math.round(dollars * 100 * 10_000) / 10_000;
}

/** Counts one answer and its cost for the caller (Settings → Usage, the allowance); a failed count changes nothing. */
const counted = (session: Session, credits: number) => Promise.resolve(session.db.rpc("ai_spent", { credits })).catch(() => null);

// ------------------------------------------------------------------ the chat format → Claude's

type Block = Anthropic.Beta.BetaContentBlockParam;

/** The chat messages as Claude takes them: the system turn apart, tool results in the user turn after the call. */
export function toClaude(messages: readonly ChatMessage[]): { system: string; messages: Anthropic.Beta.BetaMessageParam[] } {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  const push = (role: "user" | "assistant", blocks: Block[]) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role) (last.content as Block[]).push(...blocks);
    else out.push({ role, content: blocks });
  };
  const text = (t: string): Block[] => (t.trim() ? [{ type: "text", text: t }] : []);
  for (const m of messages) {
    if (m.role === "tool") push("user", [{ type: "tool_result", tool_use_id: m.tool_call_id, content: m.content || "No result." }]);
    else if (m.role === "user") push("user", text(m.content));
    else if (m.role === "assistant") {
      const calls: Block[] = (m.tool_calls ?? []).map((c) => ({ type: "tool_use", id: c.id, name: c.function.name, input: parseArgs(c.function.arguments) }));
      push("assistant", [...text(m.content.trimEnd()), ...calls]);
    }
  }
  // Tool results come first in their user turn (Claude's rule); text after them stays in order.
  for (const m of out) if (m.role === "user" && Array.isArray(m.content)) m.content.sort((a, b) => Number(b.type === "tool_result") - Number(a.type === "tool_result"));
  return { system, messages: out };
}

function parseArgs(json: string): Record<string, unknown> {
  try {
    const v = JSON.parse(json || "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The agent's tools ({type:"function", function:{name, description, parameters}}) as Claude's tools. */
export function toClaudeTools(tools: readonly unknown[]): Anthropic.Beta.BetaTool[] {
  return tools.map((t) => {
    const f = (t as { function: { name: string; description: string; parameters: Anthropic.Beta.BetaTool.InputSchema } }).function;
    return { name: f.name, description: f.description, input_schema: f.parameters };
  });
}

/**
 * What Claude answered: its text, its tool calls (in the chat shape the readers take), why it
 * stopped, what it cost (credits), and the reply itself, block by block, to send back unchanged
 * (thinking blocks included: Claude keeps its reasoning across the agent's steps).
 */
function fromClaude(model: AiModel, msg: Anthropic.Beta.BetaMessage): { content: string; calls: NativeToolCall[]; stop: string | null; credits: number; turn: ClaudeTurn } {
  let content = "";
  const calls: NativeToolCall[] = [];
  const turn: ClaudeTurn = [];
  for (const b of msg.content) {
    if (b.type === "text") {
      content += b.text;
      turn.push({ type: "text", text: b.text });
    } else {
      if (b.type === "tool_use") calls.push({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } });
      // A web search or fetch that failed on Anthropic's side comes back as a result holding an error
      // (HTTP 200, nothing raised): logged, so a run of them shows in the logs.
      if (b.type.endsWith("_tool_result")) {
        const c = (b as unknown as { content?: unknown }).content as { error_code?: unknown; type?: unknown } | unknown[] | undefined;
        const code = c && !Array.isArray(c) && typeof c === "object" ? (c.error_code ?? (String(c.type ?? "").endsWith("_error") ? c.type : undefined)) : undefined;
        if (code) console.warn(`server tool ${b.type}: ${String(code)}`);
      }
      turn.push(b as unknown as Anthropic.Beta.BetaContentBlockParam);
    }
  }
  const u = msg.usage ?? {};
  const credits = creditsFor(model, u);
  // One line per answer, so where the money goes (fresh input, cache writes, cache reads, output) can be read from the logs.
  console.info(`ai usage ${msg.model} in=${u.input_tokens ?? 0} write=${u.cache_creation_input_tokens ?? 0} read=${u.cache_read_input_tokens ?? 0} out=${u.output_tokens ?? 0} searches=${u.server_tool_use?.web_search_requests ?? 0} cents=${credits.toFixed(2)}`);
  return { content, calls, stop: msg.stop_reason, credits, turn };
}

/** The referee model costs twice Sonnet's rates (input, output, cache): its credits are doubled. */
function priced<T extends { credits: number }>(style: ModelStyle, r: T): T {
  if (style.heavy) r.credits *= 2;
  return r;
}

/**
 * A turn with its server-side calls answered: a call Anthropic ran on its side (web_search, web_fetch,
 * code_execution: a server_tool_use) whose result isn't in the same turn is dropped, and so is a result
 * without its call. Claude refuses a conversation holding one (400), so a reply that stopped at the
 * app's own tool call before its code_execution ran would otherwise block every later step.
 */
export function pairedTurn<T extends { type: string }>(turn: readonly T[]): T[] {
  const id = (b: T, key: "id" | "tool_use_id") => (b as unknown as Record<string, unknown>)[key];
  const results = new Set(turn.filter((b) => b.type.endsWith("_tool_result")).map((b) => id(b, "tool_use_id")));
  const calls = new Set(turn.filter((b) => b.type === "server_tool_use").map((b) => id(b, "id")));
  return turn.filter((b) => (b.type === "server_tool_use" ? results.has(id(b, "id")) : b.type.endsWith("_tool_result") && b.type !== "tool_result" ? calls.has(id(b, "tool_use_id")) : true));
}

/** The conversation with every assistant turn's server-side calls answered (pairedTurn); a turn left empty goes. */
export function pairedMessages(messages: Anthropic.Beta.BetaMessageParam[]): Anthropic.Beta.BetaMessageParam[] {
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of messages) {
    if (m.role !== "assistant" || typeof m.content === "string" || !m.content) {
      out.push(m);
      continue;
    }
    const content = pairedTurn(m.content);
    if (content.length) out.push(content.length === m.content.length ? m : { ...m, content });
  }
  return out;
}

/**
 * The Assistant's web tools, run on Anthropic's side: search the web and read a page (docs, a paper,
 * a dataset's download address). Sonnet gets the current versions (they filter results with code);
 * Haiku the basic ones. A few uses per step, so one step can't run up the bill.
 */
export function webTools(model: AiModel): Anthropic.Beta.BetaToolUnion[] {
  return model === "sonnet"
    ? [{ type: "web_search_20260318", name: "web_search", max_uses: 10 }, { type: "web_fetch_20260318", name: "web_fetch", max_uses: 10 }]
    : [{ type: "web_search_20250305", name: "web_search", max_uses: 10 }, { type: "web_fetch_20250910", name: "web_fetch", max_uses: 10 }];
}

/** Sonnet falls back on Anthropic's side when its safety check declines (server-side fallbacks); Haiku has none. */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/**
 * One request to Claude. The system prompt (and the tools before it) is cached, and with tools the
 * conversation too (its end moves on each step; the agent's next step reads the rest from the cache).
 */
/**
 * Whether Claude refused a kept reasoning (thinking) block: it was made under other instructions or
 * an earlier history (a deploy that changed the system prompt mid-request, an edited turn). Returns
 * the index of the message it named, or null for any other error.
 */
export function thinkingRefusedAt(e: unknown): number | null {
  if (!(e instanceof Anthropic.BadRequestError)) return null;
  const body = e.error as { error?: { message?: unknown } } | undefined;
  const message = typeof body?.error?.message === "string" ? body.error.message : e.message;
  if (!/signature|bound to a different conversation|prefix_mismatch/i.test(message)) return null;
  const at = /messages\.(\d+)/.exec(message);
  return at ? Number(at[1]) : 0;
}

/** The conversation without its reasoning blocks from message `from` on (the documented recovery: the rest is kept). */
export function withoutThinkingFrom(messages: Anthropic.Beta.BetaMessageParam[], from: number): Anthropic.Beta.BetaMessageParam[] {
  return messages.flatMap((m, i) => {
    if (i < from || m.role !== "assistant" || typeof m.content === "string" || !m.content) return [m];
    const content = m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking");
    return content.length ? [content.length === m.content.length ? m : { ...m, content }] : [];
  });
}

/** One request to Claude; a refused reasoning block (thinkingRefusedAt) is dropped and the request made once more. */
async function ask(model: AiModel, system: string, messages: Anthropic.Beta.BetaMessageParam[], style: ModelStyle, timeoutMs: number, tools?: Anthropic.Beta.BetaToolUnion[]): Promise<Anthropic.Beta.BetaMessage> {
  try {
    return await askOnce(model, system, messages, style, timeoutMs, tools);
  } catch (e) {
    const at = thinkingRefusedAt(e);
    if (at === null) throw e;
    console.warn("kept reasoning refused; asked again without it from message", at);
    return askOnce(model, system, withoutThinkingFrom(messages, at), style, timeoutMs, tools);
  }
}

async function askOnce(model: AiModel, system: string, messages: Anthropic.Beta.BetaMessageParam[], style: ModelStyle, timeoutMs: number, tools?: Anthropic.Beta.BetaToolUnion[]): Promise<Anthropic.Beta.BetaMessage> {
  const api = claude()!;
  const sonnet = model === "sonnet" || !!style.heavy;
  return api.beta.messages.create(
    {
      model: style.heavy ? AI.refereeModel : AI.models[model],
      max_tokens: style.maxTokens,
      system: system ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] : undefined,
      messages,
      output_config: { effort: style.effort },
      ...(tools?.length ? { tools, cache_control: { type: "ephemeral" as const } } : {}),
      ...(sonnet ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
    },
    { timeout: timeoutMs },
  );
}

/** Said when the provider refuses the server's key or doesn't know the model: waiting won't fix it, so it isn't retried. */
export const AI_REFUSED_KEY = "The AI can't answer right now: the server's AI key was refused. Running cells works as usual.";
/** The key in the server's settings holds characters no key has (a masked copy, "sk-ant-…••••"): every request fails before it is sent. */
export const AI_BAD_KEY = "The AI can't answer right now: the server's AI key isn't a whole key (it holds characters a key can't have, such as the dots of a hidden copy). Running cells works as usual.";
/** The AI provider's account is out of credit: no retry helps until it's topped up. */
export const AI_NO_CREDIT = "The AI can't answer right now: Pervestiga's AI account is out of credit. Running cells works as usual, and the work so far is kept; try the Assistant again later.";

/** The response for a failed request: the limit, a timeout, or a plain server error; never the raw detail. */
function failure(e: unknown, action: ErrorAction): NextResponse {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.NotFoundError) {
    console.error("AI provider refused the request", e.status, e.constructor.name);
    return jsonError(503, AI_REFUSED_KEY, undefined, "openrouter");
  }
  // Raised while the request is built, so the SDK may hand it on as the cause of a connection error.
  const raw = e instanceof Error ? `${e instanceof TypeError ? e.message : ""} ${(e.cause as { message?: unknown } | undefined)?.message ?? ""}` : "";
  if (/ByteString|invalid header value/i.test(raw)) {
    console.error("AI key in the settings isn't a whole key");
    return jsonError(503, AI_BAD_KEY, undefined, "openrouter");
  }
  if (e instanceof Anthropic.APIError && /credit balance is too low|billing/i.test(e.message)) {
    console.error("AI provider account is out of credit");
    return jsonError(503, AI_NO_CREDIT, undefined, "openrouter");
  }
  if (e instanceof Anthropic.APIConnectionTimeoutError) return apiError("timeout", 504, action);
  if (e instanceof Anthropic.RateLimitError) {
    const wait = Number(e.headers?.get?.("retry-after"));
    return apiError("rate_limited", 429, action, Number.isFinite(wait) ? wait : 60);
  }
  if (e instanceof Anthropic.BadRequestError && /prompt is too long|too many tokens|max_tokens/i.test(e.message)) return apiError("too_large", 413, action);
  return apiError("server", 502, action);
}

/** Whether trying again could help: a dropped connection or a server error (the SDK already retried once). */
const passing = (e: unknown) => !(e instanceof Anthropic.APIConnectionTimeoutError) && (e instanceof Anthropic.APIConnectionError || (e instanceof Anthropic.APIError && (e.status ?? 0) >= 500));

/** Whether a Claude failure is an outage/quota/key issue that should fail over to the user's connected OpenRouter account. */
function claudeUnavailable(e: unknown): boolean {
  if (!e) return false;
  if (e instanceof Anthropic.BadRequestError) return /credit balance is too low|billing/i.test(e.message);
  return (
    e instanceof Anthropic.AuthenticationError ||
    e instanceof Anthropic.PermissionDeniedError ||
    e instanceof Anthropic.NotFoundError ||
    e instanceof Anthropic.RateLimitError ||
    e instanceof Anthropic.APIConnectionTimeoutError ||
    e instanceof Anthropic.APIConnectionError ||
    (e instanceof Anthropic.APIError && ((e.status ?? 0) >= 500 || /credit balance is too low|billing/i.test(e.message))) ||
    (e instanceof Error && /ByteString|invalid header value/i.test(`${e.message} ${(e.cause as { message?: unknown } | undefined)?.message ?? ""}`))
  );
}

async function openRouterFailure(session: Session, key: string, e: unknown, action: ErrorAction): Promise<NextResponse> {
  if (e instanceof OpenRouterError) {
    if (e.status === 401 || e.status === 403) {
      await pruneRevokedOpenRouterKey(session, key);
      return jsonError(401, OPENROUTER_REVOKED, undefined, "openrouter");
    }
    if (e.status === 429) return jsonError(429, OPENROUTER_RATE_LIMITED, e.retryAfter ?? 60);
    if (e.status === 504) return jsonError(504, GLM_SLOW);
    if (e.status === 413 || /context length|too many tokens/i.test(e.message)) return apiError("too_large", 413, action);
    return jsonError(502, openRouterRefused(e));
  }
  return jsonError(502, GLM_UNREADABLE);
}

/**
 * What OpenRouter (or the provider behind it) said, told as it is: the failure was theirs, not
 * Pervestiga's, and the way on. Quoted text is cut out (it could echo the note).
 */
export function openRouterRefused(e: OpenRouterError): string {
  const reason = e.message.replace(/"[^"]{40,}"|'[^']{40,}'|`[^`]{40,}`/g, "…").replace(/\s+/g, " ").trim().slice(0, 240);
  const why = e.status === 402 ? "OpenRouter says your account needs credit or attention" : `OpenRouter turned the request down (${e.status}${reason ? `: ${reason}` : ""})`;
  return `GLM 5.3 couldn’t answer: ${why}. Try again, or switch to Sonnet or Haiku for this request.`;
}

/** GLM 5.3's free endpoint (and its backups) didn't finish within the step's time. */
export const GLM_SLOW = "GLM 5.3 is slow right now (OpenRouter’s free models are busy) and didn’t finish in time. Try again, or switch to Sonnet or Haiku for this request.";

/** A reply from GLM 5.3 that Pervestiga couldn't use (a malformed tool call, an empty answer). */
export const GLM_UNREADABLE = "GLM 5.3 sent back an answer Pervestiga couldn’t use. Try again, or switch to Sonnet or Haiku for this request.";

const passingOpenRouter = (e: unknown) => e instanceof OpenRouterError && e.status >= 500 && e.status !== 504;
/**
 * A request a provider rejected as written (400, 404, 422…): not the key, the rate limit or the
 * size. Sent once more with the history as plain text, which every provider reads.
 */
const rejectedShape = (e: unknown) =>
  e instanceof OpenRouterError && e.status >= 400 && e.status < 500 && ![401, 402, 403, 408, 413, 429].includes(e.status) && !/context length|too many tokens/i.test(e.message);

/**
 * Where a 400 says the request was malformed ("messages.3.content.1: ..."), without anything the user
 * wrote: quoted text is cut out and the rest is capped.
 */
export function requestFault(e: InstanceType<typeof Anthropic.APIError>): string {
  const body = e.error as { error?: { message?: unknown } } | undefined;
  const message = typeof body?.error?.message === "string" ? body.error.message : e.message;
  return message.replace(/"[^"]{40,}"|'[^']{40,}'|`[^`]{40,}`/g, "…").slice(0, 400);
}

/** The request's shape for the log: each message's role and its blocks' types, never their text. */
export const requestShape = (messages: Anthropic.Beta.BetaMessageParam[]) =>
  messages.map((m, i) => `${i}:${m.role}[${typeof m.content === "string" ? "text" : (m.content ?? []).map((b) => b.type).join(",")}]`).join(" ");

const REFUSED = "The AI declined this request. Try asking it another way.";

/**
 * Long answers (Fix's JSON): a reply cut off at max_tokens is continued in up to `batches` more
 * requests, each picking up where the last stopped, while `budgetMs` allows; what still doesn't
 * finish is turned into an answer by `salvage` (the part written so far) instead of an error.
 */
type LongAnswers = { batches: number; budgetMs: number; salvage?: (partial: string) => unknown };

/** Asked after a reply cut off at the length limit, with that reply as the model's own turn. */
const CONTINUE_PROMPT =
  "Your JSON reply above was cut off at the length limit. Write only what comes next, starting exactly at the character where it stopped: don't repeat anything, no preamble, no code fence. Together the two parts must be the complete JSON reply.";

/**
 * The reply so far joined with what the model wrote next: a fence it opened with is dropped, the
 * words it repeated from the end of the first part are written once, and a reply it started over
 * ({"message"…) replaces the first part.
 */
function joinBatch(partial: string, more: string): string {
  const next = more.replace(/^\s*```(?:json)?[ \t]*\n?/i, "");
  if (/^\s*\{\s*"message"\s*:/.test(next)) return next.trim();
  for (const rest of [next, next.trimStart()])
    for (let k = Math.min(200, partial.length, rest.length); k >= 12; k--) if (partial.endsWith(rest.slice(0, k))) return partial + rest.slice(k);
  return partial + next;
}

/** Runs askModel on the user's connected OpenRouter key (GLM 5.3 free stack). Never charges Pervestiga credits. */
async function askModelViaOpenRouter<T>(
  session: Session,
  key: string,
  action: ErrorAction,
  system: string,
  messages: Anthropic.Beta.BetaMessageParam[],
  read: (content: string) => T,
  style: ModelStyle,
  long: LongAnswers | undefined,
  native: NativeTools<unknown> | undefined,
  left: () => number,
): Promise<NextResponse> {
  let response: NextResponse | null = null;
  let ok = false;
  let cut: string | undefined;
  let flat = false;
  for (let attempt = 0; attempt < 2 && !ok; attempt++) {
    if (attempt === 1 && left() < RETRY_MIN_MS) break;
    let retry = false;
    try {
      const r = await askOpenRouter(key, system, messages, { maxTokens: style.maxTokens, timeoutMs: Math.max(left(), 10_000), tools: native?.tools, flat, effort: style.effort });
      if (r.stop === "refusal") {
        response = jsonError(422, REFUSED);
        break;
      }
      if (native) {
        response = NextResponse.json(r.stop === "max_tokens" ? native.cut(r.content) : native.read(r.content, r.calls, r.turn));
        ok = true;
      } else if (r.stop === "max_tokens") {
        response = apiError("too_large", 413, action);
        cut = r.content;
        break;
      } else {
        try {
          response = NextResponse.json(read(r.content));
          ok = true;
        } catch (e) {
          if (e instanceof FriendlyError) response = jsonError(422, e.message);
          else {
            console.error("openrouter answer unreadable", e);
            response = jsonError(502, GLM_UNREADABLE);
          }
          retry = true;
        }
      }
    } catch (e) {
      console.error("openrouter request failed", flat ? "(flat)" : "", e instanceof OpenRouterError ? `${e.status} ${e.message}` : redacted(e));
      response = await openRouterFailure(session, key, e, action);
      // A reply that broke while being read (not OpenRouter's error) is asked once more too.
      retry = passingOpenRouter(e) || (!flat && rejectedShape(e)) || !(e instanceof OpenRouterError);
      if (rejectedShape(e)) flat = true;
    }
    if (!retry) break;
  }
  if (!ok && long && cut !== undefined) {
    let partial = cut;
    for (let round = 0; round < long.batches && left() >= RETRY_MIN_MS; round++) {
      const more: Anthropic.Beta.BetaMessageParam[] = [...messages, { role: "assistant", content: partial.trimEnd() }, { role: "user", content: CONTINUE_PROMPT }];
      try {
        const next = await askOpenRouter(key, system, more, { maxTokens: style.maxTokens, timeoutMs: left(), effort: style.effort });
        if (!next.content) break;
        const joined = joinBatch(partial, next.content);
        try {
          return NextResponse.json(read(joined));
        } catch (e) {
          if (e instanceof FriendlyError) return jsonError(422, e.message);
          partial = joined;
          if (next.stop !== "max_tokens") break;
        }
      } catch (e) {
        console.error("openrouter continuation failed", e instanceof OpenRouterError ? e.status : redacted(e));
        break;
      }
    }
    const saved = long.salvage?.(partial);
    if (saved) return NextResponse.json(saved);
  }
  return response ?? apiError("server", 502, action);
}

/**
 * Asks the model and answers with `read(content)` as JSON. `read` throws a FriendlyError for an
 * answer the user should hear about in plain words (422), anything else for an unreadable one. An
 * unreadable answer, or a passing failure, is tried once more while time allows. With `native`,
 * the model acts through tools and `native.read` makes the answer.
 *
 * When `model === "glm"`, uses the user's connected OpenRouter key directly (0 credits). When a
 * Claude model hits the user's daily/monthly credit limit or Claude is unavailable/out of credit,
 * automatically fails over to the user's connected OpenRouter key if present.
 */
export async function askModel<T>(session: Session, model: AiModel, action: ErrorAction, chat: ChatMessage[] | ClaudeChat, read: (content: string) => T, style: ModelStyle = EXACT, long?: LongAnswers, native?: NativeTools<unknown>): Promise<NextResponse> {
  const { system, messages: sent } = Array.isArray(chat) ? toClaude(chat) : chat;
  const messages = pairedMessages(sent);
  const perCall = style.timeoutMs ?? TIMEOUT_MS;
  const deadline = Date.now() + Math.max(long?.budgetMs ?? 0, perCall);
  const left = () => Math.min(perCall, deadline - Date.now());

  if (model === "glm") {
    const key = await openRouterKey(session);
    if (!key) return jsonError(403, OPENROUTER_NEEDED, undefined, "openrouter");
    return askModelViaOpenRouter(session, key, action, system, messages, read, style, long, native, left);
  }

  if (!claude()) {
    const key = await openRouterKey(session);
    if (key) {
      console.warn("claude not configured; using connected openrouter");
      return askModelViaOpenRouter(session, key, action, system, messages, read, style, long, native, left);
    }
    return jsonError(503, NOT_SET_UP, undefined, "openrouter");
  }

  const gate = await allowance(session, !style.uncounted);
  if ("blocked" in gate) {
    if (gate.exhausted) {
      const key = await openRouterKey(session);
      if (key) {
        console.info(`ai quota exhausted (${gate.exhausted.why}); failing over to openrouter`);
        return askModelViaOpenRouter(session, key, action, system, messages, read, style, long, native, left);
      }
    }
    return gate.blocked;
  }

  let spent = 0;
  const tools: Anthropic.Beta.BetaToolUnion[] | undefined = native ? [...toClaudeTools(native.tools), ...webTools(model)] : undefined;
  let response: NextResponse | null = null;
  let lastError: unknown = null;
  let ok = false;
  let cut: string | undefined;
  try {
    for (let attempt = 0; attempt < 2 && !ok; attempt++) {
      if (attempt === 1 && left() < RETRY_MIN_MS) break;
      let retry = false;
      try {
        const r = priced(style, fromClaude(model, await ask(model, system, messages, style, left(), tools)));
        spent += r.credits;
        // A long web search pauses the turn: it's sent back as it is, and Claude goes on where it stopped
        // (one reply in the end: its text, calls and blocks joined).
        for (let more = 0; r.stop === "pause_turn" && more < 3 && left() >= RETRY_MIN_MS; more++) {
          const next = priced(style, fromClaude(model, await ask(model, system, [...messages, { role: "assistant", content: r.turn }], style, left(), tools)));
          spent += next.credits;
          Object.assign(r, { content: r.content + next.content, calls: [...r.calls, ...next.calls], turn: [...r.turn, ...next.turn], stop: next.stop });
        }
        // Kept for the next step only with its server-side calls answered (a paused one is sent back whole above).
        r.turn = pairedTurn(r.turn);
        if (r.stop === "refusal") {
          response = jsonError(422, REFUSED);
          break;
        }
        if (native) {
          // Cut off at the length limit: its calls are incomplete, so none are made; the loop has it write less.
          response = NextResponse.json(r.stop === "max_tokens" ? native.cut(r.content) : native.read(r.content, r.calls, r.turn));
          ok = true;
        } else if (r.stop === "max_tokens") {
          response = apiError("too_large", 413, action);
          cut = r.content;
          break;
        } else {
          try {
            response = NextResponse.json(read(r.content));
            ok = true;
          } catch (e) {
            if (e instanceof FriendlyError) response = jsonError(422, e.message);
            else {
              console.error("llm answer unreadable", e);
              response = apiError("server", 502, action);
            }
            retry = true;
          }
        }
      } catch (e) {
        lastError = e;
        console.error("llm request failed", e instanceof Anthropic.APIError ? `${e.status} ${e.name}${e instanceof Anthropic.BadRequestError ? `: ${requestFault(e)} | ${requestShape(messages)}` : ""}` : redacted(e));
        response = failure(e, action);
        retry = passing(e);
      }
      if (!retry) break;
    }
    if (!ok && long && cut !== undefined) {
      const done = await finishLong(model, system, messages, read, style, long, cut, left);
      spent += done.credits;
      if (done.response) [response, ok] = [done.response, true];
    }
    if (!ok && claudeUnavailable(lastError)) {
      const key = await openRouterKey(session);
      if (key) {
        console.warn("claude unavailable; failing over to openrouter");
        const failoverLeft = () => Math.max(left(), perCall);
        return await askModelViaOpenRouter(session, key, action, system, messages, read, style, long, native, failoverLeft);
      }
    }
    if (ok && !style.uncounted) await counted(session, spent);
    return response ?? apiError("server", 502, action);
  } finally {
    await released(session, gate.claim);
  }
}

/** Continues a cut-off reply batch by batch (LongAnswers), then salvages what didn't finish; null when nothing came of it. */
async function finishLong<T>(model: AiModel, system: string, messages: Anthropic.Beta.BetaMessageParam[], read: (content: string) => T, style: ModelStyle, long: LongAnswers, first: string, left: () => number): Promise<{ response: NextResponse | null; credits: number }> {
  let partial = first;
  let credits = 0;
  for (let round = 0; round < long.batches && left() >= RETRY_MIN_MS; round++) {
    const more: Anthropic.Beta.BetaMessageParam[] = [...messages, { role: "assistant", content: partial.trimEnd() }, { role: "user", content: CONTINUE_PROMPT }];
    let next: { content: string; stop: string | null; credits: number };
    try {
      next = priced(style, fromClaude(model, await ask(model, system, more, style, left())));
      credits += next.credits;
    } catch (e) {
      console.error("llm continuation failed", e instanceof Anthropic.APIError ? e.status : redacted(e));
      break;
    }
    if (!next.content) break;
    const joined = joinBatch(partial, next.content);
    try {
      return { response: NextResponse.json(read(joined)), credits };
    } catch (e) {
      if (e instanceof FriendlyError) return { response: jsonError(422, e.message), credits };
      partial = joined;
      if (next.stop !== "max_tokens") break; // it finished but isn't readable: salvage below
    }
  }
  const saved = long.salvage?.(partial);
  return { response: saved ? NextResponse.json(saved) : null, credits };
}

/** A picture for the seer: a data: URL of a PNG, JPEG, GIF or WebP. */
export type Picture = { url: string };

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

async function askVisionViaOpenRouter<T>(session: Session, key: string, system: string, messages: Anthropic.Beta.BetaMessageParam[], read: (content: string) => T): Promise<NextResponse> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await askOpenRouter(key, system, messages, { maxTokens: 2_000, timeoutMs: 60_000, vision: true });
      if (r.stop === "refusal") return jsonError(422, REFUSED);
      if (!r.content.trim()) {
        if (attempt === 0) continue;
        return apiError("server", 502, "agent");
      }
      return NextResponse.json(read(r.content));
    } catch (e) {
      console.error("openrouter seer failed", e instanceof OpenRouterError ? `${e.status} ${e.message}` : redacted(e));
      if (passingOpenRouter(e) && attempt === 0) continue;
      return openRouterFailure(session, key, e, "agent");
    }
  }
}

/**
 * Asks the model to look at pictures (the seer) and answers with `read(content)`. One request, tried
 * once more after a passing failure or an empty answer; uses the OpenRouter vision stack for `glm`
 * or automatically when Claude credits are exhausted or Claude is unavailable.
 */
export async function askVision<T>(session: Session, model: AiModel, system: string, prompt: string, pictures: readonly Picture[], read: (content: string) => T): Promise<NextResponse> {
  const images: Block[] = pictures.flatMap((p) => {
    const m = /^data:([^;]+);base64,(.+)$/.exec(p.url);
    const type = IMAGE_TYPES.find((t) => t === m?.[1]);
    return m && type ? [{ type: "image" as const, source: { type: "base64" as const, media_type: type, data: m[2]! } }] : [];
  });
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: [{ type: "text", text: prompt }, ...images] }];

  if (model === "glm") {
    const key = await openRouterKey(session);
    if (!key) return jsonError(403, OPENROUTER_NEEDED, undefined, "openrouter");
    return askVisionViaOpenRouter(session, key, system, messages, read);
  }
  if (!claude()) {
    const key = await openRouterKey(session);
    if (key) return askVisionViaOpenRouter(session, key, system, messages, read);
    return jsonError(503, NOT_SET_UP, undefined, "openrouter");
  }
  const gate = await allowance(session, true);
  if ("blocked" in gate) {
    if (gate.exhausted) {
      const key = await openRouterKey(session);
      if (key) return askVisionViaOpenRouter(session, key, system, messages, read);
    }
    return gate.blocked;
  }
  let spent = 0;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = fromClaude(model, await ask(model, system, messages, { effort: "low", maxTokens: 2_000 }, 60_000));
        spent += r.credits;
        if (r.stop === "refusal") return jsonError(422, REFUSED);
        if (!r.content.trim()) {
          if (attempt === 0) continue;
          return apiError("server", 502, "agent");
        }
        await counted(session, spent);
        return NextResponse.json(read(r.content));
      } catch (e) {
        console.error("seer request failed", e instanceof Anthropic.APIError ? `${e.status} ${e.name}` : e);
        if (passing(e) && attempt === 0) continue;
        if (claudeUnavailable(e)) {
          const key = await openRouterKey(session);
          if (key) {
            console.warn("claude seer unavailable; failing over to openrouter");
            return await askVisionViaOpenRouter(session, key, system, messages, read);
          }
        }
        return failure(e, "agent");
      }
    }
  } finally {
    await released(session, gate.claim);
  }
}
