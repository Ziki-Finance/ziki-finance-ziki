import "server-only";
import { claudeTurn, type AiRequest, type ClaudeToolTurn, type ClaudeTurnParams } from "@/lib/ai";
import { logger } from "@/lib/logger";
import { MARKETING_ASSISTANT_MESSAGE_MAX, type MarketingTurn } from "@/lib/marketing/assistant-shared";
import { toolParameters, type GenericTool } from "@/lib/marketing/assistant-tools";

/**
 * The tool-calling chat Ziki's assistants share (#assistants): the project chat (lib/project-chat/assistant.ts) runs
 * on `runAssistant`. The Marketing box no longer chats: it splits requests into assets and tickets
 * (lib/marketing/request-split.ts). Each step is one Claude turn through lib/ai.ts (#ai), charged to the organisation.
 */

/** Most turns of history sent to the model; older ones are dropped. */
export const MARKETING_ASSISTANT_HISTORY_MAX = 20;
/** Model calls in one reply: tool rounds, then a last call where it must answer in text. */
const MAX_STEPS = 6;
const MAX_TOKENS = 3000;

const UNAVAILABLE = "The assistant can't answer right now. Try again in a moment.";
const BUSY = "The assistant is busy (rate limit reached). Try again in a minute.";
const NOT_SET_UP = "The assistant isn't set up on this server.";
const NO_ALLOWANCE = "Your organisation's AI allowance for today is used up. Try again tomorrow.";

/** The message a person sees, with what actually went wrong after it (#assistant-errors), so they can act on it. */
const withDetail = (message: string, detail: string) => `${message} Details: ${detail}`;

/** Well-formed turns only, trimmed to the limits, starting with the person. */
export function cleanMarketingHistory(history: unknown): MarketingTurn[] {
  if (!Array.isArray(history)) return [];
  const turns = history
    .filter((turn): turn is MarketingTurn =>
      typeof turn === "object" && turn !== null &&
      ((turn as MarketingTurn).role === "user" || (turn as MarketingTurn).role === "assistant") &&
      typeof (turn as MarketingTurn).text === "string",
    )
    .map((turn) => ({ role: turn.role, text: turn.text.trim().slice(0, MARKETING_ASSISTANT_MESSAGE_MAX) }))
    .filter((turn) => turn.text)
    .slice(-MARKETING_ASSISTANT_HISTORY_MAX);
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

/** A tool call the model asked for, its input not yet checked. */
type ToolCall = { id: string; name: string; input: unknown };
type ToolResult = { id: string; name: string; content: string; isError: boolean };
type Step = { ok: true; turn: ClaudeToolTurn } | { ok: false; error: string };

/**
 * Any of Ziki's assistants (#assistants): the system prompt, the tools it may call for `context`, and the conversation,
 * whose last turn is the person's. Each step is one Claude turn, at most MAX_STEPS; tool calls run one at a time, then
 * it answers in text. A step that fails ends the run. `fallback` is the reply when the model ends without text but its
 * tools did something worth saying. `request` is who asked, when and what for: every step is charged to it.
 */
export async function runAssistant<C, R>(options: {
  request: Omit<AiRequest, "model" | "worstCase">;
  system: string;
  turns: MarketingTurn[];
  tools: GenericTool<C, R>[];
  context: C;
  run: R;
  fallback?: (run: R) => string | null;
}): Promise<{ ok: true; reply: string; run: R } | { ok: false; error: string }> {
  const { request, system, turns, tools, context, run } = options;
  const log = `[${request.where}]`;
  const messages: ClaudeTurnParams["messages"] = turns.map((turn) => ({ role: turn.role, content: turn.text }));
  const toolList: ClaudeTurnParams["tools"] = tools.map((definition) => ({ name: definition.name, description: definition.description, input_schema: toolParameters(definition) }));
  const byName = new Map(tools.map((definition) => [definition.name, definition]));

  try {
    for (let step = 1; step <= MAX_STEPS; step++) {
      const final = step === MAX_STEPS;
      const answered = await turn(request, { system, messages, tools: toolList, maxTokens: MAX_TOKENS, final }, log);
      if (!answered.ok) return answered;
      const response = answered.turn;
      if (response.stop_reason === "refusal") return { ok: false, error: withDetail("The assistant can't help with that.", "Claude refused.") };
      messages.push({ role: "assistant", content: response.content });
      const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
      const calls: ToolCall[] = !final && response.stop_reason === "tool_use"
        ? response.content.flatMap((block) => (block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : []))
        : [];
      if (!calls.length) {
        const reply = plainText(text) || options.fallback?.(run) || "";
        if (reply) return { ok: true, reply, run };
        logger.warn(`${log} The model returned no text.`);
        return { ok: false, error: withDetail(UNAVAILABLE, "the model returned no text.") };
      }
      // One at a time: results keep their order, and nothing is repeated in parallel.
      const results: ToolResult[] = [];
      for (const call of calls) results.push(await runTool(call, byName, context, run, log));
      messages.push({
        role: "user",
        content: results.map((result) => ({ type: "tool_result" as const, tool_use_id: result.id, content: result.content, ...(result.isError ? { is_error: true } : {}) })),
      });
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logger.error(`${log} The assistant failed.`, detail);
    return { ok: false, error: withDetail(UNAVAILABLE, detail) };
  }
  return { ok: false, error: withDetail(UNAVAILABLE, "no answer after the most steps allowed.") };
}

/** One Claude turn, or what the person is told when there is none. */
async function turn(request: Omit<AiRequest, "model" | "worstCase">, input: ClaudeTurnParams, log: string): Promise<Step> {
  const outcome = await claudeTurn(request, input);
  switch (outcome.status) {
    case "ok":
      return { ok: true, turn: outcome.value };
    case "not_configured":
      logger.error(`${log} No Claude key, LLM allowance or model price is set.`);
      return { ok: false, error: withDetail(NOT_SET_UP, "no Claude key, AI allowance or model price is set.") };
    case "budget_exhausted":
      return { ok: false, error: NO_ALLOWANCE };
    case "stale":
      return { ok: false, error: withDetail(UNAVAILABLE, "the request is too old.") };
    case "failed":
      logger.error(`${log} The Claude call failed.`, { httpStatus: outcome.httpStatus });
      return outcome.httpStatus === 429
        ? { ok: false, error: withDetail(BUSY, "Claude rate limit reached.") }
        : { ok: false, error: withDetail(UNAVAILABLE, `the Claude call failed${outcome.httpStatus ? ` (${outcome.httpStatus})` : ""}.`) };
  }
}

/** The page shows replies as plain text: drop the Markdown bold, italics and headings models add anyway. */
function plainText(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^(\s*)\* /gm, "$1- ")
    .trim();
}

async function runTool<C, R>(call: ToolCall, tools: Map<string, GenericTool<C, R>>, context: C, run: R, log: string): Promise<ToolResult> {
  const fail = (content: string): ToolResult => ({ id: call.id, name: call.name, content: `Error: ${content}`, isError: true });
  const definition = tools.get(call.name);
  if (!definition) return fail(`There is no tool named "${call.name}".`);
  const parsed = definition.input.safeParse(call.input ?? {});
  if (!parsed.success) {
    return fail(`The input doesn't match the tool's schema: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ")}`);
  }
  try {
    return { id: call.id, name: call.name, content: await definition.run(parsed.data, context, run), isError: false };
  } catch (error) {
    if (!(error instanceof Error)) logger.warn(`${log} A tool failed.`, { tool: call.name });
    return fail(error instanceof Error && error.message ? error.message : "The tool failed.");
  }
}
