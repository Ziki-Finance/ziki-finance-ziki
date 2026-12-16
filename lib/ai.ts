import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import {
  llmBudgetFor,
  releaseLlmReservation,
  reserveLlmBudget,
  settleLlmUsage,
  usageTokens,
  type LlmActor,
  type LlmBudget,
  type LlmTokens,
} from "@/lib/llm-budget";

/**
 * #ai: the one way Ziki calls an AI model (docs/ai.md). Every call:
 * - is made because a person or agent asked, now: `requestedAt` is when they asked, and a request more than
 *   AI_REQUEST_MAX_AGE_MS old (or dated in the future) is refused without a call. Nothing scheduled calls a model.
 * - is charged to an organisation (#llm-budget): its worst case is reserved first, and it is settled at what it used, or
 *   released when it made nothing. No organisation, no allowance or no saved price for the model: no call.
 * - is made once. There are no retries anywhere: one try with a fixed timeout, and a failure is the answer.
 * - writes one line to the AI usage log (`aiUsageLogPath`): when, what for, where, for whom, the model, tokens and cost.
 *   Never a key, a prompt or an answer.
 * The provider SDKs, addresses and keys are used only in this file.
 */

export const AI_REQUEST_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** How far ahead of the server's clock a request's time may be, for clocks that disagree a little. */
const AI_REQUEST_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** The Claude model Ziki uses, through ZIKI_CLAUDE_API_KEY. */
export const ZIKI_LLM_MODEL = "claude-sonnet-5-5";

export type AiProvider = "claude" | "openrouter";

export type AiRequest = {
  /** Who the call is charged to: always an organisation, and the person or agent who asked. */
  actor: LlmActor;
  /** What it is for, on the usage row (`marketing_request_split`). */
  purpose: string;
  /** Where in Ziki it was made, for the AI usage log (`marketing.request-split`). */
  where: string;
  /** When the person or agent asked for it. */
  requestedAt: Date;
  model: string;
  /** The most it could use, reserved against the allowance before the call. */
  worstCase: LlmTokens;
};

/** What one provider call gave back: the value (null when it answered but nothing usable), and what it used. */
export type AiAnswer<T> = { value: T | null; tokens: LlmTokens; reportedCostUsd?: number | null };

export type AiOutcome<T> =
  | { status: "ok"; value: T; usageId: string; costMicroUsd: number; budget: LlmBudget }
  /** Asked more than 12 hours ago, or dated in the future: refused, no call. */
  | { status: "stale" }
  /** No key for the provider, no allowance, or no saved price for the model: no call. */
  | { status: "not_configured" }
  | { status: "budget_exhausted"; budget: LlmBudget }
  /** One call was made and it failed, or answered with nothing usable. `httpStatus` when the provider sent one. */
  | { status: "failed"; usageId: string; budget: LlmBudget; httpStatus?: number };

/** A provider call that failed. `tokens` when the provider says it still used some (and so charged for them). */
export class AiCallError extends Error {
  constructor(message: string, readonly httpStatus?: number, readonly tokens: LlmTokens | null = null) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// The gate

/**
 * The one gate every AI call goes through. `call` makes exactly one provider request with the key it is handed, and
 * returns what it got; throwing AiCallError (or anything) is a failed call. Never retried.
 */
export async function callAi<T>(
  request: AiRequest,
  provider: AiProvider,
  call: (apiKey: string) => Promise<AiAnswer<T>>,
  now: Date = new Date(),
): Promise<AiOutcome<T>> {
  const base = { request, provider, now };
  if (!request.actor.organisationId) {
    logAi({ ...base, status: "refused", reason: "no_organisation" });
    return { status: "not_configured" };
  }
  const age = now.getTime() - request.requestedAt.getTime();
  if (!Number.isFinite(age) || age > AI_REQUEST_MAX_AGE_MS || age < -AI_REQUEST_CLOCK_SKEW_MS) {
    logAi({ ...base, status: "refused", reason: "stale_request" });
    return { status: "stale" };
  }
  const apiKey = providerKey(provider);
  if (!apiKey) {
    logAi({ ...base, status: "refused", reason: "no_api_key" });
    return { status: "not_configured" };
  }

  const reserved = await reserveLlmBudget({ actor: request.actor, purpose: request.purpose, model: request.model, worstCase: request.worstCase, now });
  if (!reserved.ok) {
    logAi({ ...base, status: "refused", reason: reserved.reason === "exhausted" ? "budget_exhausted" : "no_allowance_or_price" });
    return reserved.reason === "exhausted" ? { status: "budget_exhausted", budget: reserved.budget } : { status: "not_configured" };
  }
  const usageId = reserved.reservation.id;

  let answer: AiAnswer<T>;
  try {
    answer = await call(apiKey);
  } catch (error) {
    const failure = error instanceof AiCallError ? error : null;
    let costMicroUsd = 0;
    if (failure?.tokens) costMicroUsd = await settleLlmUsage(usageId, failure.tokens);
    else await releaseLlmReservation(usageId);
    logAi({
      ...base, status: "failed", usageId, tokens: failure?.tokens ?? null, costMicroUsd,
      reason: failure ? failure.message : error instanceof Error ? error.name : "error", httpStatus: failure?.httpStatus,
    });
    return { status: "failed", usageId, budget: await llmBudgetFor(request.actor.organisationId), ...(failure?.httpStatus ? { httpStatus: failure.httpStatus } : {}) };
  }

  // It answered: charge what it used, whatever it said.
  const costMicroUsd = await settleLlmUsage(usageId, answer.tokens, new Date(), answer.reportedCostUsd ?? null);
  const budget = await llmBudgetFor(request.actor.organisationId);
  if (answer.value === null) {
    logAi({ ...base, status: "failed", usageId, tokens: answer.tokens, costMicroUsd, reason: "no_usable_answer" });
    return { status: "failed", usageId, budget };
  }
  logAi({ ...base, status: "ok", usageId, tokens: answer.tokens, costMicroUsd });
  return { status: "ok", value: answer.value, usageId, costMicroUsd, budget };
}

function providerKey(provider: AiProvider): string | undefined {
  // OpenRouter's key has been set under several names on servers; any of them works.
  const key = provider === "claude"
    ? process.env.ZIKI_CLAUDE_API_KEY
    : process.env.OPEN_ROUTER_KEY || process.env.OPENROUTER_API_KEY || process.env.OPENROUTER_KEY || process.env.OPEN_ROUTER_API_KEY;
  return key?.trim() || undefined;
}

// ---------------------------------------------------------------------------
// Claude

/** Room for what the API adds (the output schema, message framing), in tokens; our text counts a token per byte. */
const PROMPT_OVERHEAD_TOKENS = 3000;
const CLAUDE_TIMEOUT_MS = 90_000;

export type ClaudeMessage = { role: "user" | "assistant"; content: string };
export type ClaudeImage = { type: "base64"; media_type: "image/png" | "image/jpeg" | "image/webp"; data: string };

/** The worst case a Claude call can use: its text (a token a byte), the framing, any image, and its output cap. */
export function claudeWorstCase(input: { system: string; messages: { content: string }[]; image?: unknown; maxTokens: number }): LlmTokens {
  const textBytes = Buffer.byteLength(input.system, "utf8") + input.messages.reduce((sum, message) => sum + Buffer.byteLength(message.content, "utf8"), 0);
  return { inputTokens: textBytes + PROMPT_OVERHEAD_TOKENS + (input.image ? 4096 : 0), outputTokens: input.maxTokens };
}

function claudeClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, timeout: CLAUDE_TIMEOUT_MS, maxRetries: 0 });
}

function claudeError(error: unknown): AiCallError {
  if (error instanceof Anthropic.APIError) return new AiCallError(`claude_api_error`, error.status ?? undefined);
  return new AiCallError(error instanceof Error && error.name === "APIConnectionTimeoutError" ? "timeout" : "request_failed");
}

/** Claude answering in a set shape (`schema`). The worst case is worked out from the text and `maxTokens`. */
export async function askClaude<T>(
  request: Omit<AiRequest, "model" | "worstCase">,
  input: { system: string; messages: ClaudeMessage[]; image?: ClaudeImage; schema: z.ZodType<T>; maxTokens: number; effort?: "low" | "medium" | "high" },
): Promise<AiOutcome<T>> {
  const full: AiRequest = { ...request, model: ZIKI_LLM_MODEL, worstCase: claudeWorstCase(input) };
  return callAi(full, "claude", async (apiKey) => {
    const client = claudeClient(apiKey);
    let response: Awaited<ReturnType<typeof client.messages.parse>>;
    try {
      response = await client.messages.parse({
        model: ZIKI_LLM_MODEL,
        max_tokens: input.maxTokens,
        output_config: { effort: input.effort ?? "low", format: zodOutputFormat(input.schema as z.ZodType<T> & z.ZodObject) },
        system: input.system,
        messages: input.messages.map((message, index): Anthropic.MessageParam =>
          input.image && index === input.messages.length - 1 && message.role === "user"
            ? { role: "user", content: [{ type: "image", source: input.image }, { type: "text", text: message.content }] }
            : message),
      });
    } catch (error) {
      throw claudeError(error);
    }
    const usable = response.stop_reason !== "refusal" && response.stop_reason !== "max_tokens" && response.parsed_output;
    return { value: usable ? (response.parsed_output as T) : null, tokens: usageTokens(response.usage) };
  });
}

export type ClaudeToolTurn = Anthropic.Beta.BetaMessage;
export type ClaudeTurnParams = {
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  tools: Anthropic.Beta.BetaToolUnion[];
  maxTokens: number;
  /** The tools stay listed, but it must answer in text. */
  final?: boolean;
};

/**
 * One turn of a Claude conversation with tools (an assistant's step). Its worst case is its text and `maxTokens`; each
 * turn is its own charged call.
 */
export async function claudeTurn(request: Omit<AiRequest, "model" | "worstCase">, input: ClaudeTurnParams): Promise<AiOutcome<ClaudeToolTurn>> {
  const text = JSON.stringify(input.messages) + JSON.stringify(input.tools);
  const full: AiRequest = { ...request, model: ZIKI_LLM_MODEL, worstCase: claudeWorstCase({ system: input.system, messages: [{ content: text }], maxTokens: input.maxTokens }) };
  return callAi(full, "claude", async (apiKey) => {
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await claudeClient(apiKey).beta.messages.create({
        model: ZIKI_LLM_MODEL,
        max_tokens: input.maxTokens,
        output_config: { effort: "low" },
        system: input.system,
        messages: input.messages,
        tools: input.tools,
        ...(input.final ? { tool_choice: { type: "none" } } : {}),
      });
    } catch (error) {
      throw claudeError(error);
    }
    return { value: response, tokens: usageTokens(response.usage) };
  });
}

// ---------------------------------------------------------------------------
// OpenRouter

const OPENROUTER_API = "https://openrouter.ai/api";

/**
 * One OpenRouter request (Jev's decisions, Whisper's transcriptions): `path` under its API, a JSON or form body, and
 * `read` to turn the HTTP status and parsed JSON into the value and what it used. A body it can't read is a failure.
 */
export async function askOpenRouter<T>(
  request: AiRequest,
  input: {
    path: `/${string}`;
    body: { json: unknown } | { form: FormData };
    timeoutMs: number;
    read: (status: number, body: unknown) => AiAnswer<T>;
  },
): Promise<AiOutcome<T>> {
  return callAi(request, "openrouter", async (apiKey) => {
    let response: Response;
    try {
      response = await fetch(`${OPENROUTER_API}${input.path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...("json" in input.body ? { "Content-Type": "application/json" } : {}),
          "HTTP-Referer": "https://ziki.dev",
          "X-Title": "Ziki",
        },
        body: "json" in input.body ? JSON.stringify(input.body.json) : input.body.form,
        redirect: "error",
        signal: AbortSignal.timeout(input.timeoutMs),
      });
    } catch (error) {
      throw new AiCallError(error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError") ? "timeout" : "request_failed");
    }
    const body: unknown = await response.json().catch(() => null);
    const answer = input.read(response.status, body);
    if (!response.ok) throw new AiCallError("http_error", response.status, answer.tokens.inputTokens || answer.tokens.outputTokens ? answer.tokens : null);
    return answer;
  });
}

// ---------------------------------------------------------------------------
// The AI usage log

type AiLogEntry = {
  request: AiRequest;
  provider: AiProvider;
  now: Date;
  status: "ok" | "failed" | "refused";
  reason?: string;
  usageId?: string;
  tokens?: LlmTokens | null;
  costMicroUsd?: number;
  httpStatus?: number;
};

/** Where the AI usage log is written: AI_USAGE_LOG, else logs/ai-usage.log beside the server. Off in tests unless set. */
export function aiUsageLogPath(env: Record<string, string | undefined> = process.env): string | null {
  const set = env.AI_USAGE_LOG?.trim();
  if (set) return set;
  if (env.NODE_ENV === "test" || env.VITEST) return null;
  return join(process.cwd(), "logs", "ai-usage.log");
}

/** One JSON line for one call, refused, failed or answered. No key, prompt or answer is ever in it. */
export function aiLogLine(entry: AiLogEntry): string {
  const { request } = entry;
  return JSON.stringify({
    at: entry.now.toISOString(),
    status: entry.status,
    ...(entry.reason ? { reason: entry.reason } : {}),
    purpose: request.purpose,
    where: request.where,
    provider: entry.provider,
    model: request.model,
    organisationId: request.actor.organisationId || null,
    userId: request.actor.userId ?? null,
    agentId: request.actor.agentId ?? null,
    requestedAt: Number.isFinite(request.requestedAt.getTime()) ? request.requestedAt.toISOString() : null,
    usageId: entry.usageId ?? null,
    inputTokens: entry.tokens?.inputTokens ?? 0,
    outputTokens: entry.tokens?.outputTokens ?? 0,
    costMicroUsd: entry.costMicroUsd ?? 0,
    ...(entry.httpStatus ? { httpStatus: entry.httpStatus } : {}),
  });
}

let logDirReady = false;

function logAi(entry: AiLogEntry): void {
  const path = aiUsageLogPath();
  if (!path) return;
  const line = aiLogLine(entry);
  try {
    if (!logDirReady) {
      mkdirSync(dirname(path), { recursive: true });
      logDirReady = true;
    }
    appendFileSync(path, `${line}\n`, "utf8");
  } catch {
    // The file can't be written (a read-only disk): the line still goes out, marked, so it can be picked out.
    console.log(`[ai-usage] ${line}`);
  }
}
