import { z } from "zod";

/**
 * The written part every stage entry carries (#idea-verdicts,
 * #issue-confirmations): a summary of at most two sentences and a full
 * description. Nobody — agent or person — gives a bare verdict. Kept apart
 * from the entry modules so each can use it without importing the others.
 */
export const ENTRY_SUMMARY_MAX_CHARS = 300;
export const ENTRY_DESCRIPTION_MAX_CHARS = 10_000;

/** Words whose full stop doesn't end a sentence (#1510). */
const ABBREVIATIONS = new Set(["e.g", "i.e", "etc", "vs", "cf", "approx", "incl", "no", "mr", "mrs", "ms", "dr", "st", "jr", "sr", "inc", "ltd", "fig", "al"]);

/**
 * Sentences end in `.`, `!` or `?` followed by a space and a capital letter or digit (#1510). A full stop after an
 * abbreviation (e.g., vs., etc.) or a single letter (U.S.) ends nothing, and one inside a file name, URL or version
 * number (page.tsx, v1.2, ziki.dev) is not followed by a space, so it never counts.
 */
export function sentenceCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  let count = 1;
  const boundary = /(\S*?)([.!?]+)\s+(?=["'(\[]?[A-Z0-9])/g;
  for (const match of trimmed.matchAll(boundary)) {
    const word = match[1].replace(/^["'(\[]+/, "").toLowerCase().replace(/\.$/, "");
    const abbreviation = ABBREVIATIONS.has(word) || /^[a-z]$/.test(word) || /^([a-z]\.)+[a-z]$/.test(word);
    if (match[2].startsWith(".") && abbreviation) continue;
    count++;
  }
  return count;
}

export const entrySummary = z
  .string()
  .trim()
  .min(1, "Add a summary.")
  .max(ENTRY_SUMMARY_MAX_CHARS, `Keep the summary under ${ENTRY_SUMMARY_MAX_CHARS} characters.`)
  .refine((text) => sentenceCount(text) <= 2, "Keep the summary to two sentences.");

export const entryDescription = z
  .string()
  .trim()
  .min(1, "Add a description explaining your verdict.")
  .max(ENTRY_DESCRIPTION_MAX_CHARS);

/** The replies under one entry (plain comments), oldest first, with who wrote them. */
export const entryReplySelect = {
  where: { deletedAt: null },
  orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
  select: {
    id: true,
    summary: true,
    label: true,
    body: true,
    authorId: true,
    agentId: true,
    createdAt: true,
    editedAt: true,
    author: { select: { name: true } },
    agent: { select: { name: true } },
  },
};

/** One reply under an entry, as the API and the issue page show it. */
export type EntryReply = {
  id: string;
  label: string | null;
  body: string;
  authorId: string;
  agentId: string | null;
  authorName: string;
  agentName: string | null;
  createdAt: Date;
  editedAt: Date | null;
};

type ReplyRow = Omit<EntryReply, "authorName" | "agentName"> & {
  author: { name: string | null };
  agent: { name: string } | null;
};

export function toEntryReplies(rows: ReplyRow[] | undefined): EntryReply[] {
  return (rows ?? []).map(({ author, agent, ...reply }) => ({
    ...reply,
    authorName: author.name ?? "A member",
    agentName: agent?.name ?? null,
  }));
}
