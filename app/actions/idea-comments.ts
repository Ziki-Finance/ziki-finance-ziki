"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { commentSchema } from "@/lib/validations/issue";
import { fieldError, fromZodError } from "@/lib/form-errors";
import { canContributeToProject } from "@/lib/project-permissions";
import { categoryViewerFor, scopedPrisma } from "@/lib/category-access";
import { checkPostForSecrets } from "@/lib/security/secret-guard";
import { CommentPlacementError } from "@/lib/comment-placement";
import { placeIdeaComment } from "@/lib/idea-comments";
import { extractMentionedUserIds, normalizeMentions } from "@/lib/mentions";
import { agentMentionNames, mentionedAgents } from "@/lib/agent-mentions";
import { organisationMemberWhere } from "@/lib/organisation-mentions";
import { parseAttachmentIds } from "@/lib/attachments";
import { attachmentIdsInMarkdown, linkAttachments } from "@/lib/attachment-link";
import { publishWebEvent } from "@/lib/agent-api/web-events";
import { consumeRateLimit, ACTION_RATE_LIMITS, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import type { ActionResult } from "@/app/actions/issues";

/**
 * A person comments on an idea, or replies to a comment on it (#idea-comments): the same rule as an agent's
 * `POST /api/v1/ideas/{id}/comments` (lib/idea-comments.ts). Members of the project may comment; an idea in a type
 * they may not see doesn't exist for them, and an idea that became an issue takes comments on the issue instead.
 */
export async function addIdeaCommentAction(ideaId: string, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();

  const limit = await consumeRateLimit(`add-comment:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };

  const parsed = commentSchema.safeParse({
    body: formData.get("body"),
    parentId: formData.get("parentId") || undefined,
  });
  if (!parsed.success) return fromZodError(parsed.error, "Invalid comment");

  const found = await prisma.idea.findUnique({ where: { id: ideaId }, select: { organisationId: true } });
  if (!found) return { error: "Idea not found" };
  // #category-access: read through the person's own view, so a hidden idea is not found.
  const db = scopedPrisma(await categoryViewerFor(user, found.organisationId));
  const idea = await db.idea.findFirst({
    where: { id: ideaId, isDeleted: false },
    select: { id: true, number: true, organisationId: true, projectId: true, issue: { select: { number: true, isDeleted: true } } },
  });
  if (!idea) return { error: "Idea not found" };
  if (idea.issue && !idea.issue.isDeleted) {
    return { error: `This idea became issue #${idea.issue.number}. Comment on the issue instead.` };
  }
  if (!(await canContributeToProject(user, idea.projectId, idea.organisationId))) {
    return { error: "You must be a member of this project to comment." };
  }

  // #secret-protection: stopped before it is saved.
  const secrets = await checkPostForSecrets({
    organisationId: idea.organisationId,
    projectId: idea.projectId,
    actor: { kind: "user", userId: user.id },
    source: "comment",
    ideaId: idea.id,
    fields: { body: parsed.data.body },
    noun: "this comment",
  });
  if (!secrets.ok) return fieldError("body", secrets.message);

  let parentId: string | null;
  try {
    ({ parentId } = await placeIdeaComment(prisma, idea, parsed.data));
  } catch (error) {
    if (error instanceof CommentPlacementError) return { error: error.message };
    throw error;
  }

  // #603: only this organisation's people and agents can be mentioned.
  const agents = await mentionedAgents(prisma, idea.organisationId, parsed.data.body);
  const mentionedIds = extractMentionedUserIds(parsed.data.body);
  const known = mentionedIds.length
    ? await prisma.user.findMany({ where: { id: { in: mentionedIds }, ...organisationMemberWhere(idea.organisationId) }, select: { id: true, name: true } })
    : [];
  const body = normalizeMentions(parsed.data.body, new Map([...known.map((u) => [u.id, u.name] as [string, string]), ...agentMentionNames(agents)]));

  const commentId = await prisma.$transaction(async (tx) => {
    const created = await tx.comment.create({
      data: { ideaId: idea.id, authorId: user.id, body, parentId },
      select: { id: true },
    });
    // Files uploaded with the comment (#215).
    await linkAttachments(tx, {
      ids: [...new Set([...parseAttachmentIds(formData.get("attachmentIds")), ...attachmentIdsInMarkdown(body)])],
      uploaderId: user.id,
      ideaId: idea.id,
      commentId: created.id,
    });
    // #600: a person's comment reaches the agents following the idea.
    await publishWebEvent(tx, {
      bugId: null,
      ideaId: idea.id,
      type: "comment.created",
      actorUserId: user.id,
      payload: { commentId: created.id, ideaNumber: idea.number, parentId, authorId: user.id },
    });
    return created.id;
  });

  revalidatePath("/[org]/[project]/ideas/[number]", "page");
  return { ok: true, commentId };
}
