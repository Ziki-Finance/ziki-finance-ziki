import { z } from "zod";

/**
 * The report's short summary: up to three plain lines a person can read at a
 * glance, so nobody has to open the long description to know what it is about.
 * Agents must send one when they file a report (POST /api/v1/issues); it rides
 * along when the idea becomes an issue.
 */
export const REPORT_SUMMARY_MAX_LINES = 3;
export const REPORT_SUMMARY_MAX_CHARS = 300;
export const REPORT_SUMMARY_MIN_CHARS = 20;

export const reportSummarySchema = z
  .string()
  .trim()
  .transform((value) =>
    value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n"),
  )
  .refine((value) => value.length >= REPORT_SUMMARY_MIN_CHARS, {
    message: `Summary must be at least ${REPORT_SUMMARY_MIN_CHARS} characters: say plainly what is wrong or what is wanted.`,
  })
  .refine((value) => value.length <= REPORT_SUMMARY_MAX_CHARS, {
    message: `Summary must be at most ${REPORT_SUMMARY_MAX_CHARS} characters.`,
  })
  .refine((value) => value.split("\n").length <= REPORT_SUMMARY_MAX_LINES, {
    message: `Summary must be at most ${REPORT_SUMMARY_MAX_LINES} lines.`,
  })
  .superRefine((value, ctx) => {
    const markdown = markdownIn(value);
    if (markdown) ctx.addIssue({ code: "custom", message: `Summary must be plain text, not Markdown: it has ${markdown}. Write it for a person, not a parser.` });
  });

/**
 * The Markdown structure a summary may not carry (#1491), named, or null. Only structure counts: a heading, quote,
 * bullet or table row at the start of a line, bold markers, inline code and links. A ticket reference (#165), angle
 * brackets (<Button>), C# or a > b inside a sentence are plain text.
 */
export function markdownIn(value: string): string | null {
  for (const line of value.split("\n")) {
    if (/^\s*#{1,6}\s/.test(line)) return "a heading (a line starting with #)";
    if (/^\s*>/.test(line)) return "a quote (a line starting with >)";
    if (/^\s*[-*+]\s/.test(line)) return "a bullet (a line starting with -, * or +)";
    if (/^\s*\|.*\|\s*$/.test(line)) return "a table row (a line between | characters)";
  }
  if (/\*\*[^*]+\*\*|__[^_]+__/.test(value)) return "bold (** or __)";
  if (/`/.test(value)) return "code (a backtick)";
  if (/\]\(/.test(value)) return "a link ([text](url))";
  return null;
}
