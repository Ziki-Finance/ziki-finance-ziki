import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { logger } from "@/lib/logger";
import {
  llmBudgetFor,
  releaseLlmReservation,
  reserveLlmBudget,
  settleLlmUsage,
  usageTokens,
  type LlmActor,
  type LlmBudget,
} from "@/lib/llm-budget";

/**
 * One call to Ziki's own LLM that answers in a set shape, charged to the organisation's daily allowance (#llm-budget):
 * the worst case is reserved before the call, settled at the response's usage after it, and given back when it made
 * none. The same model and key as idea structuring (lib/idea-structuring.ts).
 */
export const ZIKI_LLM_MODEL = "claude-sonnet-5-5";

/** Room for what the API adds (the output schema, message framing), in tokens; our text counts a token per byte. */
const PROMPT_OVERHEAD_TOKENS = 3000;

export type ZikiLlmOutcome<T> =
  | { status: "ok"; value: T; usageId: string; costMicroUsd: number; budget: LlmBudget }
  | { status: "no_api_key" }
  | { status: "budget_exhausted"; budget: LlmBudget }
  | { status: "not_configured"; budget: LlmBudget }
  | { status: "failed"; usageId: string; budget: LlmBudget };

export type ZikiLlmMessage = { role: "user" | "assistant"; content: string };

export async function askZikiLlm<T>(input: {
  actor: LlmActor;
  /** What the call is for, on the usage row (`marketing_request_split`). */
  purpose: string;
  system: string;
  messages: ZikiLlmMessage[];
  /** A reviewed screenshot, with the marked coordinates supplied in the last user turn. */
  image?: { type: "base64"; media_type: "image/png" | "image/jpeg" | "image/webp"; data: string };
  schema: z.ZodType<T>;
  maxTokens: number;
  effort?: "low" | "medium" | "high";
  /** For the log lines. */
  label: string;
}): Promise<ZikiLlmOutcome<T>> {
  const apiKey = process.env.ZIKI_CLAUDE_API_KEY?.trim();
  if (!apiKey) return { status: "no_api_key" };
  const log = `[${input.label}]`;

  const textBytes = Buffer.byteLength(input.system, "utf8") + input.messages.reduce((sum, message) => sum + Buffer.byteLength(message.content, "utf8"), 0);
  const reserved = await reserveLlmBudget({
    actor: input.actor,
    purpose: input.purpose,
    model: ZIKI_LLM_MODEL,
    worstCase: { inputTokens: textBytes + PROMPT_OVERHEAD_TOKENS + (input.image ? 4096 : 0), outputTokens: input.maxTokens },
  });
  if (!reserved.ok) {
    if (reserved.reason === "not_configured") logger.error(`${log} No LLM allowance or no price for ${ZIKI_LLM_MODEL} is set (super admin, LLM budget).`);
    return reserved.reason === "exhausted" ? { status: "budget_exhausted", budget: reserved.budget } : { status: "not_configured", budget: reserved.budget };
  }
  const usageId = reserved.reservation.id;

  const client = new Anthropic({ apiKey, timeout: 90_000, maxRetries: 1 });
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
    if (error instanceof Anthropic.APIError) logger.error(`${log} Claude API error ${error.status}.`, error);
    else logger.error(`${log} The call failed.`, error);
    await releaseLlmReservation(usageId);
    return { status: "failed", usageId, budget: await llmBudgetFor(input.actor.organisationId) };
  }

  // It answered: charge what it used, whatever it said.
  const costMicroUsd = await settleLlmUsage(usageId, usageTokens(response.usage));
  const budget = await llmBudgetFor(input.actor.organisationId);
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens" || !response.parsed_output) {
    logger.warn(`${log} No usable answer (stop reason ${response.stop_reason}).`);
    return { status: "failed", usageId, budget };
  }
  return { status: "ok", value: response.parsed_output as T, usageId, costMicroUsd, budget };
}
