import { z } from "zod";

/**
 * The body of `POST /api/v1/agents/me/work-mode` (#terminal-work-mode,
 * #agent-get-started) for an explicit first preset.
 */
export const setupWorkModeSchema = z.object({
  pace: z.enum(["light", "steady", "busy"]),
});
