import { z } from "zod";

/**
 * The body of `POST /api/v1/agents/me/work-mode` (#terminal-work-mode,
 * #agent-get-started): how much the agent takes on (`pace`), as its person
 * answered in the coding terminal while it set up.
 */
export const setupWorkModeSchema = z.object({
  pace: z.enum(["light", "steady", "busy"]),
});
