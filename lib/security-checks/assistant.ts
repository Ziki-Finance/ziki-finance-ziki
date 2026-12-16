import { z } from "zod";
import { askClaude, type AiRequest } from "@/lib/ai";
import { loadPrompt } from "@/lib/prompts";

/**
 * Ziki's security assistant (#security-checks, plan part C3), for signed-in
 * clients only. It reads what someone types about what they want secured,
 * answers questions about checking with Ziki, and picks out the website,
 * server or GitHub repo to check. It creates nothing: the caller adds the
 * site and leads the client to "Show it's yours".
 *
 * Each answer is one Claude call through lib/ai.ts (#ai), charged to the
 * organisation for the person asking. Without a key or allowance, or on any
 * failure, it returns null and the caller asks for the address plainly.
 */

/** Most turns of history sent to the model; older ones are dropped. */
export const ASSISTANT_HISTORY_MAX = 12;
/** Longest message a client may send to the assistant. */
export const ASSISTANT_MESSAGE_MAX = 600;

export type AssistantTurn = { role: "user" | "assistant"; text: string };
export type AssistantReply = { reply: string; target: string | null };

const Reply = z.object({
  reply: z
    .string()
    .describe("What to say back to the client: one or two short, plain sentences."),
  target: z
    .string()
    .nullable()
    .describe(
      "The website address, server address or GitHub repo the client clearly wants checked, exactly as they gave it (for example settle.ng, ssh://api.settle.ng or github.com/settle/app). Null until they have given one.",
    ),
});


/** Who is asking, when: the access organisation and the signed-in person, at the moment the action began. */
export type AssistantRequest = Pick<AiRequest, "actor" | "requestedAt">;

/** The conversation as the model takes it: the last turns, trimmed, starting and ending with the client. Null if it can't. */
function modelTurns(history: AssistantTurn[], max: number): { role: "user" | "assistant"; content: string }[] | null {
  const turns = history
    .filter((turn) => turn.text.trim())
    .slice(-max)
    .map((turn) => ({ role: turn.role, content: turn.text.slice(0, ASSISTANT_MESSAGE_MAX) }));
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns.length && turns[turns.length - 1].role === "user" ? turns : null;
}

/**
 * Ask the assistant for its next reply, or null if it can't answer now.
 * `scans` is what's known about the client's own scans (scansContextNote): one
 * line each, counts only, read on the server.
 */
export async function askSecurityAssistant(history: AssistantTurn[], scans: string, request: AssistantRequest): Promise<AssistantReply | null> {
  const messages = modelTurns(history, ASSISTANT_HISTORY_MAX);
  if (!messages) return null;
  const outcome = await askClaude(
    { ...request, purpose: "security_assistant", where: "security-assistant" },
    {
      system: `${loadPrompt("security-assistant")}\n\nThe client's scans:\n${scans.trim() || "None yet."}`,
      messages,
      schema: Reply,
      maxTokens: 1000,
    },
  );
  if (outcome.status !== "ok" || !outcome.value.reply.trim()) return null;
  return { reply: outcome.value.reply.trim().slice(0, 500), target: outcome.value.target?.trim() || null };
}

const SiteAnswer = z.object({ answer: z.string().describe("The answer to the client's question, in plain text.") });

/** Answer a question about one site's scan, from the saved history and what's known about the site, or null. */
export async function askAboutSite(history: AssistantTurn[], context: string, request: AssistantRequest): Promise<string | null> {
  const messages = modelTurns(history, 20);
  if (!messages) return null;
  const outcome = await askClaude(
    { ...request, purpose: "security_site_chat", where: "security-assistant.site" },
    {
      system: `${loadPrompt("security-site-assistant")}\n\nWhat's known about this site:\n${context}`,
      messages,
      schema: SiteAnswer,
      maxTokens: 600,
    },
  );
  const text = outcome.status === "ok" ? outcome.value.answer.trim() : "";
  return text ? text.slice(0, 1200) : null;
}
