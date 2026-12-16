import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { IssueApiError } from "@/lib/agent-api/errors";
import { audit } from "@/lib/agents/audit";
import type { NotesActor } from "@/lib/project-notes";
import { BUILT_IN_NOTE_SECTIONS, noteSection, noteSectionKey, type NoteSectionInfo } from "@/lib/note-section-catalog";
export { BUILT_IN_NOTE_SECTIONS, noteSection, noteSectionKey } from "@/lib/note-section-catalog";
export type { NoteSectionInfo } from "@/lib/note-section-catalog";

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

export const ENTRY_MAX = 20_000;
export const entryInput = z.object({ body: z.string().trim().min(1).max(ENTRY_MAX) }).strict();
export const entryCommentInput = z.object({ body: z.string().trim().min(1).max(5_000) }).strict();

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
  const [counts, organisationSections, projectSections] = await Promise.all([
    prisma.projectNoteEntry.groupBy({ by: ["section"], where: { projectId: actor.projectId }, _count: { _all: true } }),
    prisma.organisationNoteSection.findMany({ where: { organisationId: actor.organisationId }, select: { section: true } }),
    prisma.projectNoteSection.findMany({ where: { projectId: actor.projectId }, select: { section: true } }),
  ]);
  const count = new Map(counts.map((row) => [row.section, row._count._all]));
  const keys = new Set([...counts.map((row) => row.section), ...organisationSections.map((row) => row.section), ...projectSections.map((row) => row.section)]);
  const others = [...keys].filter((key) => !BUILT_IN_NOTE_SECTIONS.some((section) => section.key === key)).sort();
  return {
    sections: [...BUILT_IN_NOTE_SECTIONS.map((section) => section.key), ...others].map((key) => ({ ...noteSection(key), entries: count.get(key) ?? 0 })),
  };
}

/** Effective section document followed by its existing project entries and comments. */
export async function readNoteSection(actor: NotesActor, sectionParam: string) {
  const key = requireSectionKey(sectionParam);
  const [rows, organisation, project] = await Promise.all([prisma.projectNoteEntry.findMany({
    where: { projectId: actor.projectId, section: key },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { comments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  }), prisma.organisationNoteSection.findUnique({ where: { organisationId_section: { organisationId: actor.organisationId, section: key } } }),
  prisma.projectNoteSection.findUnique({ where: { projectId_section: { projectId: actor.projectId, section: key } } })]);
  return {
    section: noteSection(key),
    document: project ? { ...project, source: "project" as const } : organisation ? { ...organisation, source: "organisation" as const } : null,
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
