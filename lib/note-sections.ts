import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { IssueApiError } from "@/lib/agent-api/errors";
import { audit } from "@/lib/agents/audit";
import type { NotesActor } from "@/lib/project-notes";

/**
 * Note sections (#note-sections): the project notes, by topic. A section (Website Structure first) is a list of
 * entries, each one piece of information. Agents and people add entries. An agent rewrites or removes only its own;
 * on someone else's it writes a comment, so the author (and everyone) sees what is wrong. People rewrite or remove
 * their own, and organisation owners and admins any. Every agent on the project reads them, by API or on the Notes
 * page, where each section is an item in the sidebar.
 *
 * Research marketing tasks (lib/marketing/research.ts) fill a section: "Research the site structure" is a task to
 * find the site's structure and add it to Website Structure.
 */

export type NoteSectionInfo = { key: string; name: string; description: string | null };

/** The sections every project has, shown in the sidebar even while empty. */
export const BUILT_IN_NOTE_SECTIONS: readonly NoteSectionInfo[] = [
  {
    key: "website-structure",
    name: "Website Structure",
    description:
      "How the website is built: its kinds of page, their addresses (for example /<make>/<model>/<year>/pricing), the menus and links between them, and which pages exist and which are missing.",
  },
];

export const ENTRY_MAX = 20_000;
export const entryInput = z.object({ body: z.string().trim().min(1).max(ENTRY_MAX) }).strict();
export const entryCommentInput = z.object({ body: z.string().trim().min(1).max(5_000) }).strict();

/** A section's key from its name or key: "Website Structure" → "website-structure". Null when nothing is left. */
export function noteSectionKey(input: string): string | null {
  const key = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return key.length >= 2 ? key : null;
}

/** A section's name: a built-in one's, else its key's words in title case. */
export function noteSection(key: string): NoteSectionInfo {
  const builtIn = BUILT_IN_NOTE_SECTIONS.find((section) => section.key === key);
  if (builtIn) return builtIn;
  const name = key.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return { key, name, description: null };
}

function requireSectionKey(input: string): string {
  const key = noteSectionKey(decodeURIComponent(input));
  if (!key) throw new IssueApiError(404, "There is no such notes section. Use a key like website-structure.");
  return key;
}

type EntryRow = { agentId: string | null; ownerId: string };

/** Whether the entry is the actor's own: an agent's by the agent, a person's by that person in the app. */
function isOwn(actor: NotesActor, entry: EntryRow): boolean {
  return actor.agent ? entry.agentId === actor.agent.agentId : entry.agentId === null && entry.ownerId === actor.userId;
}

/** Agents change only their own entries; people their own, and owners and admins any. */
function canChange(actor: NotesActor, entry: EntryRow): boolean {
  return isOwn(actor, entry) || (!actor.agent && actor.canEdit);
}

const author = (actor: NotesActor) => ({ agentId: actor.agent?.agentId ?? null, ownerId: actor.userId, authorName: actor.name });

/** Every section of the project: the built-in ones, then any other that has entries, each with its entry count. */
export async function listNoteSections(actor: NotesActor) {
  const counts = await prisma.projectNoteEntry.groupBy({ by: ["section"], where: { projectId: actor.projectId }, _count: { _all: true } });
  const count = new Map(counts.map((row) => [row.section, row._count._all]));
  const others = counts.map((row) => row.section).filter((key) => !BUILT_IN_NOTE_SECTIONS.some((section) => section.key === key)).sort();
  return {
    sections: [...BUILT_IN_NOTE_SECTIONS.map((section) => section.key), ...others].map((key) => ({ ...noteSection(key), entries: count.get(key) ?? 0 })),
  };
}

/** A section's entries, oldest first, each with its comments and whether the actor may change it. */
export async function readNoteSection(actor: NotesActor, sectionParam: string) {
  const key = requireSectionKey(sectionParam);
  const rows = await prisma.projectNoteEntry.findMany({
    where: { projectId: actor.projectId, section: key },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { comments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  });
  return {
    section: noteSection(key),
    entries: rows.map((row) => ({
      id: row.id,
      body: row.body,
      authorName: row.authorName,
      agentId: row.agentId,
      mine: isOwn(actor, row),
      canChange: canChange(actor, row),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      comments: row.comments.map((comment) => ({
        id: comment.id,
        body: comment.body,
        authorName: comment.authorName,
        agentId: comment.agentId,
        mine: isOwn(actor, comment),
        createdAt: comment.createdAt,
      })),
    })),
  };
}

export async function addNoteEntry(actor: NotesActor, sectionParam: string, input: unknown) {
  const key = requireSectionKey(sectionParam);
  const { body } = entryInput.parse(input);
  return prisma.$transaction(async (db) => {
    const entry = await db.projectNoteEntry.create({ data: { projectId: actor.projectId, section: key, body, ...author(actor) } });
    if (actor.agent) await audit(actor.agent, "notes.entry.add", `note-entry:${entry.id}`, { section: key }, { db });
    return { entry };
  });
}

async function changeableEntry(actor: NotesActor, entryId: string) {
  const entry = await prisma.projectNoteEntry.findFirst({ where: { id: entryId, projectId: actor.projectId } });
  if (!entry) throw new IssueApiError(404, "That notes entry doesn't exist.");
  if (!canChange(actor, entry)) {
    throw new IssueApiError(
      403,
      actor.agent
        ? "This entry is another author's. You can't change or remove it: write a comment on it saying what is wrong (POST .../comments)."
        : "Only its author, or an organisation owner or admin, changes this entry.",
    );
  }
  return entry;
}

export async function editNoteEntry(actor: NotesActor, entryId: string, input: unknown) {
  const { body } = entryInput.parse(input);
  const found = await changeableEntry(actor, entryId);
  return prisma.$transaction(async (db) => {
    const entry = await db.projectNoteEntry.update({ where: { id: found.id }, data: { body } });
    if (actor.agent) await audit(actor.agent, "notes.entry.edit", `note-entry:${entry.id}`, { section: entry.section, before: found.body }, { db });
    return { entry };
  });
}

export async function removeNoteEntry(actor: NotesActor, entryId: string) {
  const found = await changeableEntry(actor, entryId);
  await prisma.$transaction(async (db) => {
    await db.projectNoteEntry.delete({ where: { id: found.id } });
    if (actor.agent) await audit(actor.agent, "notes.entry.remove", `note-entry:${found.id}`, { section: found.section, body: found.body }, { db });
  });
  return { id: found.id, removed: true };
}

export async function addNoteEntryComment(actor: NotesActor, entryId: string, input: unknown) {
  const { body } = entryCommentInput.parse(input);
  const entry = await prisma.projectNoteEntry.findFirst({ where: { id: entryId, projectId: actor.projectId }, select: { id: true, section: true } });
  if (!entry) throw new IssueApiError(404, "That notes entry doesn't exist.");
  return prisma.$transaction(async (db) => {
    const comment = await db.projectNoteEntryComment.create({ data: { entryId: entry.id, body, ...author(actor) } });
    if (actor.agent) await audit(actor.agent, "notes.entry.comment", `note-entry:${entry.id}`, { section: entry.section }, { db });
    return { comment };
  });
}
