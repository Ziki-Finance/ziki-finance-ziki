import { z } from "zod";

/**
 * Evidence files (#confirmation-files): the files, and optionally the lines, an
 * entry says it is about. Only stored ones are read now, by the re-check rules
 * (lib/agent-api/rechecks.ts).
 */

export const MAX_EVIDENCE_FILES = 20;

export const evidenceFileSchema = z
  .object({
    /** A path in the repository, e.g. "app/api/v1/ideas/route.ts". */
    path: z.string().trim().min(1, "Each file needs a path.").max(300),
    /** Optional line or range, e.g. "42" or "40-58". */
    lines: z
      .string()
      .trim()
      .max(60)
      .regex(/^\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*$/, "lines is a line or a range, such as 42 or 40-58.")
      .optional(),
  })
  .strict();

export type EvidenceFile = z.infer<typeof evidenceFileSchema>;

export const evidenceFilesSchema = z.array(evidenceFileSchema).max(MAX_EVIDENCE_FILES);

/** Reads a stored `files` column; anything malformed reads as no files. */
export function storedEvidenceFiles(value: unknown): EvidenceFile[] {
  const parsed = evidenceFilesSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}
