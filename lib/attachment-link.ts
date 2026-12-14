/** The ids of files a text shows or links to, as `/api/attachments/<id>`. */
export function attachmentIdsInMarkdown(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...new Set([...text.matchAll(/\/api\/attachments\/([a-z0-9]{8,40})\b/gi)].map((match) => match[1]))];
}

/**
 * What a file is attached to: a ticket (and maybe one of its comments), or a private security finding
 * (#security-findings), whose files only the people who may see it can read (its ticket too, when it is given).
 */
export type AttachmentTarget =
  | { bugId: string; commentId?: string | null }
  | { securityFindingId: string; bugId?: string };
