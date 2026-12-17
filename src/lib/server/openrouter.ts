// Server-side only: "Connect OpenRouter" (OAuth PKCE, no client secret or app registration) and
// OpenRouter chat/vision calls on the user's own connected key.
//
// The user taps Connect, authorizes on openrouter.ai, and comes back with ?code=…; the server
// exchanges the code with its PKCE verifier for a user-controlled OpenRouter API key, seals it with
// AES-256-GCM (lib/server/secret-box.ts), and saves it in private.ai_keys via public.set_ai_key.
// Keys are never logged or returned to the browser.
import { createHash, randomBytes } from "node:crypto";
import { APP_NAME, OPENROUTER_MODELS } from "@/config/app";
import type { NativeToolCall } from "./llm-types";
import { canSeal, open, seal } from "./secret-box";
import type { Session } from "./session";

const AUTHORIZE_URL = "https://openrouter.ai/auth";
const EXCHANGE_URL = "https://openrouter.ai/api/v1/auth/keys";
const KEY_INFO_URL = "https://openrouter.ai/api/v1/auth/key";
const CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const CALLBACK_PATH = "/api/openrouter/callback";

/** The cookie holding one OpenRouter connect's PKCE verifier and state (sent only to /api/openrouter). */
export const OPENROUTER_CONNECT_COOKIE = "pv_or_connect";
/** private.ai_keys.key check constraint caps sealed length at 600 chars. */
const MAX_SEALED = 600;

export { appOrigin } from "./background-runs";

const b64url = (b: Buffer) => b.toString("base64url");

/** A fresh PKCE pair and CSRF state for one OpenRouter connect. */
export function newOpenRouterConnect(): { verifier: string; challenge: string; state: string } {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()), state: b64url(randomBytes(16)) };
}

/** OpenRouter's authorize page, returning to our callback with ?code and ?state. */
export function openRouterAuthorizeUrl(origin: string, challenge: string, state: string): string {
  const q = new URLSearchParams({
    callback_url: `${origin}${CALLBACK_PATH}`,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  return `${AUTHORIZE_URL}?${q}`;
}

/** A usable OpenRouter API key: non-empty, no whitespace, short enough to fit private.ai_keys sealed. */
export const isOpenRouterKey = (v: unknown): v is string => typeof v === "string" && v.length >= 16 && v.length <= 320 && !/\s/.test(v);

/** SHA-256 hex digest of the key: OpenRouter's own handle for openrouter.ai/keys/<hash> (owner only). */
export const openRouterKeyHash = (key: string): string => createHash("sha256").update(key).digest("hex");

/** Exchanges the OAuth authorization code + PKCE verifier for the user's OpenRouter API key. */
export async function exchangeOpenRouterCode(code: string, verifier: string): Promise<string | null> {
  const res = await fetch(EXCHANGE_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
    signal: AbortSignal.timeout(15_000),
  }).catch((e: unknown) => {
    console.error("openrouter token exchange failed", e);
    return null;
  });
  if (!res) return null;
  if (!res.ok) {
    console.error("openrouter token exchange refused", res.status, (await res.text().catch(() => "")).slice(0, 200));
    return null;
  }
  const body = (await res.json().catch(() => null)) as { key?: unknown } | null;
  if (!body || !isOpenRouterKey(body.key)) {
    console.error("openrouter token answer has no usable key");
    return null;
  }
  return body.key;
}

/** Seals and stores the user's OpenRouter key in private.ai_keys. False when it couldn't be saved. */
export async function saveOpenRouterKey(session: Session, key: string): Promise<boolean> {
  if (!isOpenRouterKey(key)) return false;
  const sealed = seal(key);
  if (sealed.length > MAX_SEALED) {
    console.error("openrouter key too long to store", sealed.length);
    return false;
  }
  const { error } = await session.db.rpc("set_ai_key", { provider: "openrouter", key: sealed, key_hash: openRouterKeyHash(key) });
  if (error) console.error("set_ai_key failed", error);
  return !error;
}

/** Removes the user's stored OpenRouter key. */
export async function disconnectOpenRouter(session: Session): Promise<boolean> {
  const { error } = await session.db.rpc("set_ai_key", { provider: "openrouter", key: "", key_hash: "" });
  if (error) console.error("disconnect openrouter failed", error);
  return !error;
}

/** Reads and unseals the user's OpenRouter key; null if none is connected or it cannot be opened. */
export async function openRouterKey(session: Session): Promise<string | null> {
  if (!canSeal()) return null;
  const r = await Promise.resolve(session.db.rpc("ai_key")).catch((e: unknown) => ({ data: null, error: e }));
  if (r.error || !r.data || typeof r.data !== "object") return null;
  const row = r.data as { provider?: unknown; key?: unknown };
  if (row.provider !== "openrouter" || typeof row.key !== "string" || !row.key) return null;
  const plain = open(row.key);
  return isOpenRouterKey(plain) ? plain : null;
}

/** Checks whether OpenRouter still accepts a key: "ok", "refused" (401/403 revoked), or "unknown". */
async function keyStillWorks(key: string): Promise<"ok" | "refused" | "unknown"> {
  const res = await fetch(KEY_INFO_URL, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (!res) return "unknown";
  if (res.status === 401 || res.status === 403) return "refused";
  return res.ok ? "ok" : "unknown";
}

export interface OpenRouterStatus {
  connected: boolean;
  keyHash: string | null;
  manageUrl: string | null;
  connectedAt: string | null;
  usedAt: string | null;
  removed: boolean;
}

/** How the user's OpenRouter connection looks in Settings; never the key itself. */
export async function openRouterStatus(session: Session): Promise<OpenRouterStatus> {
  const r = await Promise.resolve(session.db.rpc("ai_key_status")).catch((e: unknown) => ({ data: null, error: e }));
  if (r.error || !r.data || typeof r.data !== "object") {
    return { connected: false, keyHash: null, manageUrl: null, connectedAt: null, usedAt: null, removed: false };
  }
  const d = r.data as { provider?: unknown; key_hash?: unknown; connected_at?: unknown; used_at?: unknown };
  if (d.provider !== "openrouter" || typeof d.key_hash !== "string") {
    return { connected: false, keyHash: null, manageUrl: null, connectedAt: null, usedAt: null, removed: false };
  }
  return {
    connected: true,
    keyHash: d.key_hash,
    manageUrl: `https://openrouter.ai/keys/${d.key_hash}`,
    connectedAt: typeof d.connected_at === "string" ? d.connected_at : null,
    usedAt: typeof d.used_at === "string" ? d.used_at : null,
    removed: false,
  };
}

/** Verifies the stored key against OpenRouter; forgets it and returns true if revoked. */
export async function pruneRevokedOpenRouterKey(session: Session, key: string): Promise<boolean> {
  if ((await keyStillWorks(key)) !== "refused") return false;
  await disconnectOpenRouter(session);
  return true;
}

// ------------------------------------------------------------------ OpenRouter Chat Completions

export class OpenRouterError extends Error {
  readonly status: number;
  readonly retryAfter?: number;
  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.name = "OpenRouterError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export type OpenAIMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> }
  | { role: "assistant"; content: string | null; tool_calls?: NativeToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

/** Structural shape matching Claude message params without importing the Anthropic SDK here. */
export interface OpenRouterInputBlock {
  type: string;
  text?: string | null;
  id?: string | null;
  name?: string | null;
  input?: unknown;
  tool_use_id?: string | null;
  content?: unknown;
  source?: unknown;
  thinking?: string | null;
  signature?: string | null;
}

export interface OpenRouterInputMessage {
  role: "user" | "assistant" | "system";
  content?: string | readonly OpenRouterInputBlock[];
}

export type OpenRouterTurnBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };

/** Converts a Claude-shaped conversation (including mixed-provider transcripts) into OpenAI chat messages. */
export function claudeToOpenAI(system: string, messages: readonly OpenRouterInputMessage[]): OpenAIMessage[] {
  const out: OpenAIMessage[] = [];
  if (system.trim()) out.push({ role: "system", content: system });
  for (const m of messages) {
    if (typeof m.content === "string") {
      if (m.content.trim()) out.push({ role: m.role, content: m.content });
      continue;
    }
    const blocks = m.content ?? [];
    if (m.role === "system") {
      const text = blocks.map((b) => (b.type === "text" && typeof b.text === "string" ? b.text : "")).filter(Boolean).join("\n");
      if (text.trim()) out.push({ role: "system", content: text });
      continue;
    }
    if (m.role === "assistant") {
      let text = "";
      const calls: NativeToolCall[] = [];
      for (const b of blocks) {
        if (b.type === "text" && typeof b.text === "string") text += b.text;
        else if (b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string") {
          calls.push({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } });
        }
        // Claude-only thinking / server_tool_use / *_tool_result blocks are omitted cleanly.
      }
      if (text.trim() || calls.length) {
        out.push({ role: "assistant", content: text.trimEnd() || null, ...(calls.length ? { tool_calls: calls } : {}) });
      }
    } else {
      // User turn: tool_result blocks become role:"tool" messages; text/image blocks become a user message.
      const userParts: Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> = [];
      for (const b of blocks) {
        if (b.type === "tool_result" && typeof b.tool_use_id === "string") {
          const content =
            typeof b.content === "string"
              ? b.content
              : Array.isArray(b.content)
                ? (b.content as Array<{ type?: unknown; text?: unknown }>).map((c) => (c.type === "text" && typeof c.text === "string" ? c.text : "")).filter(Boolean).join("\n")
                : "";
          out.push({ role: "tool", tool_call_id: b.tool_use_id, content: content || "No result." });
        } else if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
          userParts.push({ type: "text", text: b.text });
        } else if (b.type === "image" && b.source && typeof b.source === "object") {
          const src = b.source as { type?: unknown; media_type?: unknown; data?: unknown };
          if (src.type === "base64" && typeof src.media_type === "string" && typeof src.data === "string") {
            userParts.push({ type: "image_url", image_url: { url: `data:${src.media_type};base64,${src.data}` } });
          }
        }
      }
      if (userParts.length === 1 && userParts[0]!.type === "text") out.push({ role: "user", content: userParts[0]!.text });
      else if (userParts.length > 0) out.push({ role: "user", content: userParts });
    }
  }
  return out;
}

/**
 * Makes the chat valid for the strictest provider behind OpenRouter's free routes: a tool reply
 * only right after the assistant turn that called it (an orphan becomes plain user text), every
 * call answered (a missing reply becomes "No result."), no null content, consecutive user turns
 * joined, and the first turn after the system prompt a user turn.
 */
export function strictChat(messages: readonly OpenAIMessage[]): OpenAIMessage[] {
  const out: OpenAIMessage[] = [];
  let open = new Set<string>();
  // Orphan tool results, said as user text once the calls in progress are all answered.
  let stray: string[] = [];
  const pushUser = (text: string) => {
    const last = out.at(-1);
    if (last?.role === "user" && typeof last.content === "string") last.content = `${last.content}\n\n${text}`;
    else out.push({ role: "user", content: text });
  };
  const closeOpen = () => {
    for (const id of open) out.push({ role: "tool", tool_call_id: id, content: "No result." });
    open = new Set();
    if (stray.length) pushUser(stray.join("\n\n"));
    stray = [];
  };
  for (const m of messages) {
    if (m.role === "tool") {
      if (open.has(m.tool_call_id)) {
        open.delete(m.tool_call_id);
        out.push(m);
      } else stray.push(`Tool result:\n${m.content}`);
      continue;
    }
    closeOpen();
    if (m.role === "assistant") {
      const calls = m.tool_calls?.length ? m.tool_calls : undefined;
      out.push({ role: "assistant", content: m.content ?? "", ...(calls ? { tool_calls: calls } : {}) });
      if (calls) open = new Set(calls.map((c) => c.id));
    } else if (m.role === "user" && typeof m.content === "string") pushUser(m.content);
    else out.push(m.role === "system" && out.some((o) => o.role !== "system") ? { role: "user", content: m.content } : m);
  }
  closeOpen();
  const first = out.findIndex((m) => m.role !== "system");
  if (first >= 0 && out[first]!.role !== "user") out.splice(first, 0, { role: "user", content: "Go on." });
  return out;
}

/**
 * The same conversation with no tool turns at all: each call and its result written as text. A
 * provider that rejects the native shape still reads this; the current step's tools stay offered.
 */
export function flatChat(messages: readonly OpenAIMessage[]): OpenAIMessage[] {
  const text: OpenAIMessage[] = [];
  for (const m of messages) {
    if (m.role === "assistant") {
      const calls = (m.tool_calls ?? []).map((c) => `[called ${c.function.name} ${c.function.arguments.slice(0, 2000)}]`);
      const said = [m.content ?? "", ...calls].filter((t) => t.trim()).join("\n");
      if (said) text.push({ role: "assistant", content: said });
    } else if (m.role === "tool") text.push({ role: "user", content: `Tool result:\n${m.content}` });
    else text.push(m);
  }
  // Same-role neighbours joined, so turns alternate.
  const out: OpenAIMessage[] = [];
  for (const m of text) {
    const last = out.at(-1);
    if (last && last.role === m.role && m.role !== "system" && typeof last.content === "string" && typeof m.content === "string") last.content = `${last.content}\n\n${m.content}`;
    else out.push({ ...m } as OpenAIMessage);
  }
  return strictChat(out);
}

/** Strips inline <think>…</think> reasoning tags some open models emit inside content. */
export function stripThinkTags(text: string): string {
  const withoutClosed = text.replace(/<think>[\s\S]*?<\/think>\s*/gi, "");
  // Unclosed <think> at the start means the model ran out of tokens while thinking.
  return withoutClosed.replace(/^\s*<think>[\s\S]*$/i, "").trim();
}

function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== "string") return {};
  try {
    const v = JSON.parse(raw || "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function readMessageContent(raw: unknown): string {
  if (typeof raw === "string") return stripThinkTags(raw);
  if (Array.isArray(raw)) {
    return stripThinkTags(
      raw
        .map((p) => (p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
        .join(""),
    );
  }
  return "";
}

export interface OpenRouterReply {
  content: string;
  calls: NativeToolCall[];
  stop: string | null;
  credits: number;
  turn: OpenRouterTurnBlock[];
  modelUsed: string;
}

interface RawCompletion {
  model?: string;
  error?: { message?: string; code?: number; metadata?: { raw?: unknown; provider_name?: unknown } };
  choices?: Array<{
    finish_reason?: string | null;
    error?: { message?: string; code?: number };
    message?: {
      content?: unknown;
      tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: unknown } }>;
    };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * OpenRouter's reason, with the provider's own words when it passed them on ("Provider returned
 * error" alone says nothing): which provider, and its message, capped.
 */
function errorText(error: RawCompletion["error"], fallback: string): string {
  const base = typeof error?.message === "string" && error.message.trim() ? error.message.trim() : fallback;
  const meta = error?.metadata;
  const provider = typeof meta?.provider_name === "string" ? meta.provider_name : "";
  let raw = "";
  if (typeof meta?.raw === "string") {
    try {
      const j = JSON.parse(meta.raw) as { error?: { message?: unknown }; message?: unknown; detail?: unknown };
      const m = j.error?.message ?? j.message ?? j.detail;
      raw = typeof m === "string" ? m : meta.raw;
    } catch {
      raw = meta.raw;
    }
  }
  return `${base}${provider ? ` (${provider})` : ""}${raw && raw !== base ? `: ${raw}` : ""}`.slice(0, 300);
}

/** Sends one chat completion to OpenRouter using the free fallback model list. */
export async function askOpenRouter(
  apiKey: string,
  system: string,
  messages: readonly OpenRouterInputMessage[],
  opts: { maxTokens: number; timeoutMs: number; tools?: readonly unknown[]; vision?: boolean; flat?: boolean; effort?: "low" | "medium" | "high" },
): Promise<OpenRouterReply> {
  // OpenRouter refuses a fallback list longer than 3.
  const models = (opts.vision ? [...OPENROUTER_MODELS.vision] : [...OPENROUTER_MODELS.text]).slice(0, 3);
  const body: Record<string, unknown> = {
    model: models[0],
    models,
    route: "fallback",
    messages: (opts.flat ? flatChat : strictChat)(claudeToOpenAI(system, messages)),
    max_tokens: opts.maxTokens,
    // How long a reasoning model (GLM 5.3) thinks, as for Claude; models without it ignore this.
    ...(opts.effort ? { reasoning: { effort: opts.effort } } : {}),
  };
  if (opts.tools?.length) {
    body.tools = opts.tools;
    body.tool_choice = "auto";
  }

  let res: Response;
  try {
    res = await fetch(CHAT_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "http-referer": "https://pervestiga.vercel.app",
        "x-title": APP_NAME,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
  } catch (e: unknown) {
    const isTimeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new OpenRouterError(isTimeout ? 504 : 502, isTimeout ? "timeout" : "connection failed");
  }

  // OpenRouter answers 200 at once and keeps the line open while the model works: a slow model runs
  // out of time here, reading the body, not at fetch.
  let rawText: string;
  try {
    rawText = await res.text();
  } catch (e: unknown) {
    const isTimeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new OpenRouterError(isTimeout ? 504 : 502, isTimeout ? "timeout" : "connection dropped");
  }
  let parsed: RawCompletion | null = null;
  try {
    parsed = rawText ? (JSON.parse(rawText) as RawCompletion) : null;
  } catch {
    parsed = null;
  }
  const retryAfter = Number(res.headers.get("retry-after"));
  const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;

  if (!res.ok) throw new OpenRouterError(res.status, errorText(parsed?.error, `HTTP ${res.status}`), wait);
  const choice = parsed?.choices?.[0];
  const embeddedError = parsed?.error ?? choice?.error;
  if (embeddedError) {
    throw new OpenRouterError(Number(embeddedError.code) || 502, errorText(embeddedError, "OpenRouter error"), wait);
  }
  if (!choice?.message) throw new OpenRouterError(502, rawText.trim() ? "OpenRouter returned no choice" : "OpenRouter sent back an empty reply");

  const content = readMessageContent(choice.message.content);
  const calls: NativeToolCall[] = [];
  const turn: OpenRouterTurnBlock[] = [];
  if (content) turn.push({ type: "text", text: content });
  for (const [idx, c] of (choice.message.tool_calls ?? []).entries()) {
    const name = c.function?.name;
    if (!name) continue;
    const id = c.id || `or_call_${Date.now()}_${idx}`;
    const argsObj = parseToolArgs(c.function?.arguments);
    calls.push({ id, type: "function", function: { name, arguments: JSON.stringify(argsObj) } });
    turn.push({ type: "tool_use", id, name, input: argsObj });
  }

  const finish = choice.finish_reason ?? null;
  const stop = finish === "length" ? "max_tokens" : finish === "content_filter" ? "refusal" : finish === "tool_calls" ? "tool_use" : "end_turn";
  const modelUsed = parsed?.model ?? models[0]!;
  console.info(`ai usage openrouter:${modelUsed} in=${parsed?.usage?.prompt_tokens ?? 0} out=${parsed?.usage?.completion_tokens ?? 0} cents=0.00`);
  return { content, calls, stop, credits: 0, turn, modelUsed };
}
