import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { loadPrompt } from "@/lib/prompts";
const output = z.object({ description: z.string().trim().min(30).max(2000) });
export type DescriptionContext = { name: string; organisation: string; brief: { product: string | null; audience: string | null } | null; details: string };
/** Ziki-managed drafting only: never writes or fetches repository/website content. */
export async function generateProjectDescription(context: DescriptionContext): Promise<string | null> {
  const apiKey = process.env.ZIKI_CLAUDE_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    const client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 0 });
    const response = await client.messages.parse({
      model: "claude-sonnet-5-5", max_tokens: 900,
      output_config: { effort: "low", format: zodOutputFormat(output) },
      system: loadPrompt("project-description"),
      messages: [{ role: "user", content: JSON.stringify(context) }],
    });
    if (response.stop_reason !== "end_turn") return null;
    const parsed = output.safeParse(response.parsed_output);
    return parsed.success ? parsed.data.description : null;
  } catch {
    logger.warn("[project-description] Draft generation unavailable; no project content logged.");
    return null;
  }
}
