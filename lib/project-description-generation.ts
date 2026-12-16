import { z } from "zod";
import { askClaude } from "@/lib/ai";
import type { LlmActor } from "@/lib/llm-budget";
import { loadPrompt } from "@/lib/prompts";

const output = z.object({ description: z.string().trim().min(30).max(2000) });
export type DescriptionContext = { name: string; organisation: string; brief: { product: string | null; audience: string | null } | null; details: string };

/**
 * Drafts a project's description for its owner to review, through lib/ai.ts (#ai), charged to the organisation. Never
 * writes or fetches repository or website content. Null when there is no draft (no key, no allowance, or it failed).
 */
export async function generateProjectDescription(context: DescriptionContext, actor: LlmActor, requestedAt: Date): Promise<string | null> {
  const outcome = await askClaude(
    { actor, purpose: "project_description", where: "project-settings.description", requestedAt },
    { system: loadPrompt("project-description"), messages: [{ role: "user", content: JSON.stringify(context) }], schema: output, maxTokens: 900 },
  );
  return outcome.status === "ok" ? outcome.value.description : null;
}
