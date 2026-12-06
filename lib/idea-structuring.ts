import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { formatStructuredDescription, isUnstructuredDraft } from "@/lib/ideas";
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
 * Structure an idea as it is submitted (#idea-intake): Claude reads what the
 * person typed and writes it up as a clear idea (a title and the standard
 * headings) before it is saved, instead of saving the raw text as it is.
 *
 * Uses ZIKI_CLAUDE_API_KEY with Claude Sonnet 5.5 at low effort: a quick,
 * cheap extraction. Every call is charged to the organisation's daily LLM
 * allowance (#llm-budget, lib/llm-budget.ts): the worst case is reserved before
 * the call and settled at the response's usage after it. Without the key, with
 * the allowance used up, or if the call fails or is declined, nothing is
 * structured and the caller decides: the web form saves the idea as typed, the
 * agent endpoint refuses.
 */
export const STRUCTURING_MODEL = "claude-sonnet-5-5";
const MODEL = STRUCTURING_MODEL;
const MAX_OUTPUT_TOKENS = 2000;
/**
 * Room for what the API adds to the prompt (the output schema, message framing) on top of our own text, in tokens.
 * Our text is counted at one token per UTF-8 byte, which no tokenizer exceeds, so the reservation is a true worst case.
 */
const PROMPT_OVERHEAD_TOKENS = 2000;
export const STRUCTURING_PURPOSE = "idea_structuring";
const TITLE_MAX = 200;
const DESCRIPTION_MAX = 5000;

const IdeaExtraction = z.object({
  title: z.string().describe("A short, specific title for the idea: what should change, in plain words (at most 12 words)."),
  summary: z.string().describe("One sentence: what the person wants."),
  problem: z.string().describe("What is wrong or missing today, in the person's own terms where possible."),
  proposedSolution: z.string().describe("The change or feature being asked for. If they did not propose one, say what needs deciding."),
  acceptanceCriteria: z.array(z.string()).describe("2 to 5 short, checkable conditions that show it is done."),
});

const SYSTEM = `You turn ideas that people type into a product tracker into clear, structured ideas that other people and coding agents can act on.

Stay faithful to what the person wrote. Do not invent requirements, numbers, names or scope that it doesn't state or clearly imply. Keep their meaning and their wording where it is already clear. Write plainly, in the same language they used.`;

export type StructuredIdea = { title: string; description: string };

/**
 * Whether an idea is sent for structuring: anything a person typed that isn't
 * already in the standard headings. Short ideas are structured too: they are
 * the ones that most need writing up (the model is told not to invent scope,
 * and to say what still needs deciding).
 */
export function shouldStructureIdea(description: string): boolean {
  return description.trim().length > 0 && isUnstructuredDraft({ createdByAgentId: null, description });
}

export type StructuringUsage = { model: string; inputTokens: number; outputTokens: number; costMicroUsd: number };

/**
 * What structuring an idea came to. Only `structured` changes the idea; `budget_exhausted` and `not_configured` made
 * no call; `failed` made one (charged at its usage when it answered, released when it didn't).
 */
export type StructuringOutcome =
  | { status: "structured"; idea: StructuredIdea; usage: StructuringUsage; usageId: string; budget: LlmBudget }
  | { status: "skipped"; reason: "no_api_key" | "already_structured" }
  | { status: "budget_exhausted"; budget: LlmBudget }
  | { status: "not_configured"; budget: LlmBudget }
  | { status: "failed"; usage: StructuringUsage | null; usageId: string; budget: LlmBudget };

function userPrompt(input: { title: string; description: string }): string {
  return `Structure this idea.\n\nTitle they gave: ${input.title || "(none)"}\n\nWhat they wrote:\n${input.description}`;
}

/** The most input tokens the call can be billed for: our text at a token per byte, plus the API's own additions. */
function worstCaseInputTokens(prompt: string): number {
  return Buffer.byteLength(SYSTEM, "utf8") + Buffer.byteLength(prompt, "utf8") + PROMPT_OVERHEAD_TOKENS;
}

/**
 * Structure an idea, charged to `actor`'s organisation. `actor` is built on the server (the signed-in person or the
 * agent key), never from what the client sent.
 */
export async function structureIdea(input: { title: string; description: string }, actor: LlmActor): Promise<StructuringOutcome> {
  // Already in the standard headings: nothing to write up, whether or not an LLM is configured.
  if (!shouldStructureIdea(input.description)) return { status: "skipped", reason: "already_structured" };
  const apiKey = process.env.ZIKI_CLAUDE_API_KEY?.trim();
  // Missing key: no call, so nothing is reserved or charged.
  if (!apiKey) return { status: "skipped", reason: "no_api_key" };

  const prompt = userPrompt(input);
  const reserved = await reserveLlmBudget({
    actor,
    purpose: STRUCTURING_PURPOSE,
    model: MODEL,
    worstCase: { inputTokens: worstCaseInputTokens(prompt), outputTokens: MAX_OUTPUT_TOKENS },
  });
  if (!reserved.ok) {
    if (reserved.reason === "not_configured") {
      logger.error(`[ideas] No LLM allowance or no price for ${MODEL} is set (super admin, LLM budget); saving the idea as typed.`);
    }
    return reserved.reason === "exhausted"
      ? { status: "budget_exhausted", budget: reserved.budget }
      : { status: "not_configured", budget: reserved.budget };
  }
  const usageId = reserved.reservation.id;

  const client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1 });
  let response: Awaited<ReturnType<typeof client.messages.parse>>;
  try {
    response = await client.messages.parse({
      model: MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      output_config: { effort: "low", format: zodOutputFormat(IdeaExtraction) },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      logger.error("[ideas] ZIKI_CLAUDE_API_KEY was rejected; saving the idea as typed.");
    } else if (error instanceof Anthropic.RateLimitError) {
      logger.warn("[ideas] Claude rate limit reached; saving the idea as typed.");
    } else if (error instanceof Anthropic.APIError) {
      logger.error(`[ideas] Claude API error ${error.status}; saving the idea as typed.`, error);
    } else {
      logger.error("[ideas] Structuring the idea failed; saving it as typed.", error);
    }
    // No answer, so no usage: the reservation is given back.
    await releaseLlmReservation(usageId);
    return { status: "failed", usage: null, usageId, budget: await llmBudgetFor(actor.organisationId) };
  }

  // It answered: charge what it used, whatever it said.
  const tokens = usageTokens(response.usage);
  const costMicroUsd = await settleLlmUsage(usageId, tokens);
  const usage: StructuringUsage = { model: MODEL, ...tokens, costMicroUsd };
  const budget = await llmBudgetFor(actor.organisationId);

  const idea = toStructuredIdea(input, response);
  return idea ? { status: "structured", idea, usage, usageId, budget } : { status: "failed", usage, usageId, budget };
}

function toStructuredIdea(
  input: { title: string; description: string },
  response: { stop_reason?: string | null; parsed_output?: z.infer<typeof IdeaExtraction> | null },
): StructuredIdea | null {
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return null;
  const extracted = response.parsed_output;
  if (!extracted) return null;

  const title = extracted.title.trim().slice(0, TITLE_MAX);
  const structured = formatStructuredDescription(input.description, {
    summary: extracted.summary,
    problem: extracted.problem,
    proposedSolution: extracted.proposedSolution,
    acceptanceCriteria: extracted.acceptanceCriteria,
  }).trim();
  // Keep what they actually typed under the write-up when it fits, so nothing is lost.
  const withOriginal = `${structured}\n\n## Original request\n${input.description.trim()}`;
  const description = withOriginal.length <= DESCRIPTION_MAX ? withOriginal : structured.slice(0, DESCRIPTION_MAX);
  if (title.length < 3 || description.length < 10) return null;
  return { title, description };
}
