import "server-only";
import { z } from "zod";

/**
 * What an assistant's tools look like (lib/marketing/assistant.ts `runAssistant`). Each tool runs for the project the
 * signed-in person opened, never one the model names: the model only chooses which tool and its input, checked against
 * the tool's schema.
 */

/** What the model is shown of a tool: its name, what it does, and its input schema. */
export type ToolSpec = { name: string; description: string; input: z.ZodObject };

/**
 * A tool any assistant can offer (lib/marketing/assistant.ts `runAssistant`): `C` is what it runs for (the project the
 * signed-in person opened), `R` what the run collects besides the reply.
 */
export type GenericTool<C, R> = ToolSpec & {
  /** The text the model reads back. Throw to tell the model it failed. */
  run(input: unknown, context: C, run: R): Promise<string>;
};

/** The tool's input schema, as the model sees it (a JSON Schema object). */
export function toolParameters(definition: ToolSpec): { type: "object"; [key: string]: unknown } {
  const { $schema: _schema, ...parameters } = z.toJSONSchema(definition.input) as { type: "object"; [key: string]: unknown };
  void _schema;
  return parameters;
}
