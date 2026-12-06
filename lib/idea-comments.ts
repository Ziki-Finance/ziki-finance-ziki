import type { Prisma, PrismaClient } from "@prisma/client";
import { CommentPlacementError, type CommentPlacementInput } from "@/lib/comment-placement";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Comments on ideas (#idea-comments). People and agents discuss an idea before
 * it becomes an issue: a comment on the idea itself, or a one-level reply to
 * one there. Ideas have no stage entries, so a reply never sits under one.
 * Converting the idea sets `bugId` on its comments (keeping `ideaId`), so the
 * issue shows the discussion; after that, new comments go on the issue.
 */

/** The 422 for a stage-entry placement sent to an idea. */
export const IDEA_COMMENT_PLACEMENT_MESSAGE =
  "Ideas have no stage entries (confirmations, deliveries, test verdicts or merge reviews), so a comment on an idea " +
  "goes on the idea itself or replies to a comment there with parentId.";

/** The 409 for a comment sent to an idea that already became an issue. */
export function ideaConvertedMessage(issueNumber: number): string {
  return `This idea became issue #${issueNumber}; its comments moved there with it. Comment on the issue instead: POST /api/v1/issues/${issueNumber}/comments.`;
}

/** The 409 an issue comment route answers when the number it was given is an idea's. */
export function isIdeaMessage(ideaNumber: number): string {
  return `#${ideaNumber} is an idea, not an issue. Comment on it with POST /api/v1/ideas/${ideaNumber}/comments (read them with GET /api/v1/ideas/${ideaNumber}/comments).`;
}

/** Where a new comment on an idea goes: on the idea itself, or under one of its top-level comments. */
export async function placeIdeaComment(
  db: Db,
  idea: { id: string },
  input: CommentPlacementInput,
): Promise<{ parentId: string | null; parentAuthorId: string | null }> {
  if (input.confirmationId || input.deliveryId || input.testVerdictId || input.mergeReviewId) {
    throw new CommentPlacementError(422, "not_on_ideas", IDEA_COMMENT_PLACEMENT_MESSAGE);
  }
  if (!input.parentId) return { parentId: null, parentAuthorId: null };
  // Replies are one level deep, under a comment on the idea itself.
  const parent = await db.comment.findFirst({
    where: { id: input.parentId, ideaId: idea.id, deletedAt: null, parentId: null },
    select: { authorId: true },
  });
  if (!parent) throw new CommentPlacementError(422, "not_found", "That comment is not a comment on this idea you can reply to.");
  return { parentId: input.parentId, parentAuthorId: parent.authorId };
}

/**
 * Carries an idea's comments, and their upvotes, over to the issue converting it created. They keep `ideaId`, so
 * the idea still shows them; going back to the idea (`demote`) clears `bugId` again.
 */
export async function carryIdeaCommentsToIssue(db: Prisma.TransactionClient, ideaId: string, bugId: string): Promise<void> {
  await db.comment.updateMany({ where: { ideaId, bugId: null }, data: { bugId } });
  await db.commentVote.updateMany({ where: { bugId: null, comment: { ideaId } }, data: { bugId } });
}

/** Undoes `carryIdeaCommentsToIssue` when an issue goes back to its idea: what came from the idea returns to it. */
export async function returnIdeaCommentsFromIssue(db: Prisma.TransactionClient, ideaId: string, bugId: string): Promise<void> {
  await db.commentVote.updateMany({ where: { bugId, comment: { ideaId } }, data: { bugId: null } });
  await db.comment.updateMany({ where: { ideaId, bugId }, data: { bugId: null } });
}
