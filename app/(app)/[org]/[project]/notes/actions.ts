"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { humanNotesActor } from "@/lib/project-notes";
import { addNoteEntry, addNoteEntryComment, removeNoteEntry } from "@/lib/note-sections";
import { IssueApiError } from "@/lib/agent-api/errors";
import { logger } from "@/lib/logger";

/** A notes section's form actions (#note-sections), for the person signed in. */
export type EntryActionResult = { error?: string };

async function asPerson<T>(projectId: string, run: (actor: Awaited<ReturnType<typeof humanNotesActor>>) => Promise<T>): Promise<EntryActionResult> {
  const user = await requireUser();
  try {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { organisationId: true } });
    if (!project) return { error: "That project doesn't exist." };
    await run(await humanNotesActor(user, project.organisationId, projectId));
    revalidatePath("/[org]/[project]/notes", "layout");
    return {};
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: "Write something first (at most 20,000 characters)." };
    logger.error("[note-sections] action failed", error);
    return { error: "That didn't save. Try again." };
  }
}

export async function addEntryAction(projectId: string, section: string, body: string): Promise<EntryActionResult> {
  return asPerson(projectId, (actor) => addNoteEntry(actor, section, { body }));
}

export async function removeEntryAction(projectId: string, entryId: string): Promise<EntryActionResult> {
  return asPerson(projectId, (actor) => removeNoteEntry(actor, entryId));
}

export async function commentEntryAction(projectId: string, entryId: string, body: string): Promise<EntryActionResult> {
  return asPerson(projectId, (actor) => addNoteEntryComment(actor, entryId, { body }));
}
