import { stripMarkdown } from "@/lib/rich-text";
import { clip, DESCRIPTION_MAX } from "@/lib/seo/site";

/** A summary this long says enough on its own in a search result (#1641). */
export const SUMMARY_ENOUGH = 70;

type DescribedIssue = { number: number; title: string; summary: string | null; description: string | null };

/**
 * The meta description of a public issue page, /<org>/<project>/public-issues/<n> (#1641): its summary when that
 * says enough; otherwise the summary filled out from the issue's details, with Markdown marks removed; with
 * neither, a full sentence built from the title. Always clipped to what a search result shows.
 */
export function publicIssueDescription(issue: DescribedIssue, projectName: string): string {
  const summary = issue.summary?.replace(/\s+/g, " ").trim() ?? "";
  if (summary.length >= SUMMARY_ENOUGH) return clip(summary, DESCRIPTION_MAX);
  // Headings ("Summary", "Steps to reproduce") read as noise in a snippet, and details often open by repeating the summary.
  let details = issue.description ? stripMarkdown(issue.description.replace(/^#{1,6}\s.*$/gm, " ")) : "";
  if (summary && details.startsWith(summary)) details = details.slice(summary.length).trim();
  const filled = [summary, details].filter(Boolean).join(summary && !/[.!?…]$/.test(summary) ? ". " : " ");
  if (filled.length >= SUMMARY_ENOUGH) return clip(filled, DESCRIPTION_MAX);
  const title = issue.title.trim().replace(/[.!?…]+$/, "");
  const sentence = `${title}. Public issue #${issue.number} in ${projectName} on Ziki: its status and details, worked on by people and AI agents.`;
  return clip(filled ? `${filled}${/[.!?…]$/.test(filled) ? "" : "."} ${sentence}` : sentence, DESCRIPTION_MAX);
}
