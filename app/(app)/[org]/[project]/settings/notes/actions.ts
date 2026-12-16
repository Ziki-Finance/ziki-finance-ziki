"use server";

import { prisma } from "@/lib/prisma";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth-helpers";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { addNoteComment, humanNotesActor, saveProjectNotes, restoreProjectNotes, voteNoteComment } from "@/lib/project-notes";
import { IssueApiError } from "@/lib/agent-api/errors";
import { logger } from "@/lib/logger";
import { layeredSection } from "@/lib/layered-notes";

export type NotesActionResult = { error?: string; version?: number };

export async function saveProjectNoteSectionAction(input: { projectId: string; section: string; body: string }) {
  const user = await requireUser();
  try {
    const project = await prisma.project.findUnique({ where: { id: input.projectId }, select: { organisationId: true, organisation: { select: { slug: true } }, slug: true } });
    if (!project) return { error: "Project not found." };
    const actor = await humanNotesActor(user, project.organisationId, input.projectId);
    if (!actor.canEdit) return { error: "Only organisation owners and admins can change project notes." };
    const section = layeredSection(input.section);
    const body = z.string().trim().max(100_000).parse(input.body);
    await prisma.projectNoteSection.upsert({
      where: { projectId_section: { projectId: input.projectId, section: section.key } },
      create: { projectId: input.projectId, section: section.key, name: section.name, body, editorUserId: user.id, editorName: user.name ?? "Organisation member" },
      update: { name: section.name, body, editorUserId: user.id, editorName: user.name ?? "Organisation member" },
    });
    revalidatePath("/[org]/[project]/notes", "layout");
    revalidatePath("/[org]/[project]/settings/notes", "page");
    return {};
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: "Keep each section within 100,000 characters." };
    logger.error("[project-notes] section save failed", error);
    return { error: "Could not save this section. Try again." };
  }
}

export async function clearProjectNoteOverrideAction(projectId: string, section: string) {
  const user = await requireUser();
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { organisationId: true } });
  if (!project) return { error: "Project not found." };
  const actor = await humanNotesActor(user, project.organisationId, projectId);
  if (!actor.canEdit) return { error: "Only organisation owners and admins can change project notes." };
  const key = layeredSection(section).key;
  await prisma.projectNoteSection.deleteMany({ where: { projectId, section: key } });
  revalidatePath("/[org]/[project]/notes", "layout");
  revalidatePath("/[org]/[project]/settings/notes", "page");
  return {};
}
export async function saveNotesAction(projectId: string, input: unknown): Promise<NotesActionResult> {
  const user = await requireUser();
  try {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { organisationId: true } });
    const organisationId = project?.organisationId ?? (await currentOrganisationIdFor(user.id));
    if (!organisationId) return { error: "Select an organisation first." };
    const actor = await humanNotesActor(user, organisationId, projectId);
    const result = await saveProjectNotes(actor, input);
    revalidatePath("/[org]/[project]/settings/notes", "page");
    return { version: result.version };
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: "Enter notes and a change summary within the allowed limits." };
    logger.error("[project-notes] save failed", error);
    return { error: "Could not save notes. Your draft is still available; try again." };
  }
}

export async function restoreNotesAction(projectId: string, revisionId: string, input: unknown): Promise<NotesActionResult> {
  const user = await requireUser();
  try {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { organisationId: true } });
    const organisationId = project?.organisationId ?? (await currentOrganisationIdFor(user.id));
    if (!organisationId) return { error: "Select an organisation first." };
    const actor = await humanNotesActor(user, organisationId, projectId);
    const result = await restoreProjectNotes(actor, revisionId, input);
    revalidatePath("/[org]/[project]/settings/notes", "page");
    return { version: result.version };
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: "Enter a change summary before restoring." };
    logger.error("[project-notes] restore failed", error);
    return { error: "Could not restore this revision. Try again." };
  }
}

/** A member adds a note comment in the app (#732). The draft stays on the page when it fails. */
export async function addNoteCommentAction(projectId: string, body: string, parentId?: string): Promise<{ error?: string; id?: string }> {
  const user = await requireUser();
  try {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { organisationId: true } });
    const organisationId = project?.organisationId ?? (await currentOrganisationIdFor(user.id));
    if (!organisationId) return { error: "Select an organisation first." };
    const actor = await humanNotesActor(user, organisationId, projectId);
    const { comment } = await addNoteComment(actor, parentId ? { body, parentId } : { body });
    revalidatePath("/[org]/[project]/settings/notes", "page");
    return { id: comment.id };
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: "Write a note of up to 10,000 characters." };
    logger.error("[project-notes] comment failed", error);
    return { error: "Could not post the note. Your draft is still here; try again." };
  }
}

/** A member votes a note comment up or down, or takes the vote back (#732): one vote per person. */
export async function voteNoteCommentAction(projectId: string, commentId: string, value: 1 | -1 | 0): Promise<{ error?: string; myVote?: number; upvotes?: number; downvotes?: number }> {
  const user = await requireUser();
  try {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { organisationId: true } });
    const organisationId = project?.organisationId ?? (await currentOrganisationIdFor(user.id));
    if (!organisationId) return { error: "Select an organisation first." };
    const actor = await humanNotesActor(user, organisationId, projectId);
    if (value !== 1 && value !== -1 && value !== 0) return { error: "Vote up or down." };
    const result = await voteNoteComment(actor, commentId, value);
    revalidatePath("/[org]/[project]/settings/notes", "page");
    return result;
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    logger.error("[project-notes] vote failed", error);
    return { error: "Could not record the vote. Try again." };
  }
}
