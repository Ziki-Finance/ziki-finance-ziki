import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import {
  agentCommentSchema,
  issueJson,
  issueProject,
  normalizeOrganisationMentions,
  REPEAT_COMMENT_WINDOW_MS,
  withCommentVotes,
} from "@/lib/agent-api/issues";
import { decodeCursor, LIMIT_RANGE_ERROR, pageSize, toPage, type IssueCursor } from "@/lib/agent-api/create-policy";
import { parseIssueRef } from "@/lib/issue-ref";
import { attachmentIdsInMarkdown, linkAttachments } from "@/lib/attachment-link";
import { CommentPlacementError } from "@/lib/comment-placement";
import { ideaConvertedMessage, placeIdeaComment } from "@/lib/idea-comments";
import { canSeeWork, EVERY_CATEGORY, type CategoryViewer } from "@/lib/category-access";

/**
 * Comments on ideas through the agent API (#idea-comments):
 * `GET` and `POST /api/v1/ideas/{id}/comments`, the same shape as an issue's
 * comments. A comment goes on the idea itself or replies to a top-level
 * comment there (`parentId`); ideas have no stage entries to reply under.
 */

type Scope = { organisationId: string; projectId: string };

/** What a comment on an idea carries in reads: the issue comment's fields, with the idea it is on. */
export const ideaCommentSelect = {
  id: true, ideaId: true, bugId: true, summary: true, label: true, body: true, reason: true,
  authorId: true, agentId: true, parentId: true, createdAt: true, editedAt: true,
  author: { select: { id: true, name: true } },
  agent: { select: { id: true, name: true } },
  _count: { select: { votes: true } },
} satisfies Prisma.CommentSelect;

/** The idea a route names, by number or id, in the caller's project; 404 when it isn't there or can't be seen. */
async function ideaFor(scope: Scope, ref: string, viewer: CategoryViewer, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const parsed = parseIssueRef(ref);
  const idea = await db.idea.findFirst({
    where: { ...scope, isDeleted: false, ...(parsed.kind === "number" ? { number: parsed.number } : { id: parsed.id }) },
    select: { id: true, number: true, typeId: true, reporterId: true, issue: { select: { number: true, isDeleted: true } } },
  });
  // #category-access: an idea in a type the agent may not see doesn't exist for it, exactly as the idea read says.
  if (!idea || !canSeeWork(viewer, idea)) throw new IssueApiError(404, "Idea not found.");
  return idea;
}

/** Comments strictly after `cursor` in the older-first paging order (#604). */
function commentsAfter(cursor: IssueCursor): Prisma.CommentWhereInput {
  return {
    OR: [
      { createdAt: { gt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { gt: cursor.id } },
    ],
  };
}

/** The latest comments on an idea, newest first, for the idea read (as an issue read keeps its latest 100). */
export async function latestIdeaComments(ideaId: string, take = 100) {
  const rows = await prisma.comment.findMany({
    where: { ideaId, deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
    select: ideaCommentSelect,
  });
  return rows.map(withCommentVotes);
}

/**
 * `GET /api/v1/ideas/{id}/comments?after=&limit=`: non-deleted comments on one idea, oldest first, with the shared
 * `(createdAt, id)` cursor and `{ items, nextCursor }` shape. A converted idea still lists the comments it took.
 */
export async function listAgentIdeaComments(scope: Scope, ideaRef: string, params: URLSearchParams, viewer: CategoryViewer = EVERY_CATEGORY) {
  const cursorRaw = params.get("after");
  const cursor = decodeCursor(cursorRaw);
  if (cursorRaw !== null && !cursor) throw new IssueApiError(400, "Invalid cursor.");
  const limit = pageSize(params.get("limit"));
  if (limit === null) throw new IssueApiError(422, LIMIT_RANGE_ERROR);
  const idea = await ideaFor(scope, ideaRef, viewer);
  const rows = await prisma.comment.findMany({
    where: { ideaId: idea.id, deletedAt: null, ...(cursor ? commentsAfter(cursor) : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
    select: ideaCommentSelect,
  });
  const page = toPage(rows, limit);
  return { ...page, items: page.items.map(withCommentVotes) };
}

/**
 * `POST /api/v1/ideas/{id}/comments`: the agent comments on an idea for its owner. The body is an issue comment's
 * (`summary`, `body`, `label`, `reason`, `attachmentIds`, `parentId`); a stage-entry placement answers 422
 * `not_on_ideas`, an idea that already became an issue 409 `idea_converted`, and the same text again within the hour
 * 409 `duplicate_comment`.
 */
export async function commentOnAgentIdea(agent: AgentContext, request: NextRequest, ideaRef: string, viewer: CategoryViewer = EVERY_CATEGORY) {
  const raw = await issueJson(request);
  if (raw && typeof raw === "object" && !Array.isArray(raw) && ("type" in raw || "metadata" in raw)) {
    throw new IssueApiError(400, "comment_has_no_type", { message: "Comments have no type or metadata. Send summary and body, and parentId to reply to a comment on the idea." });
  }
  const input = agentCommentSchema.parse(raw);
  const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
  const comment = await prisma.$transaction(async (tx) => {
    const idea = await ideaFor(scope, ideaRef, viewer, tx);
    if (idea.issue && !idea.issue.isDeleted) {
      const message = ideaConvertedMessage(idea.issue.number);
      throw new IssueApiError(409, message, { error: "idea_converted", message, issueNumber: idea.issue.number });
    }
    let placement: Awaited<ReturnType<typeof placeIdeaComment>>;
    try {
      placement = await placeIdeaComment(tx, idea, input);
    } catch (error) {
      if (!(error instanceof CommentPlacementError)) throw error;
      throw new IssueApiError(error.status, error.message, { error: error.code, message: error.message });
    }
    const body = await normalizeOrganisationMentions(tx, scope.organisationId, input.body);
    // #1509: the same agent posting the same text on the same idea again within the hour is a repeat.
    const repeat = await tx.comment.findFirst({
      where: { ideaId: idea.id, agentId: agent.agentId, body, deletedAt: null, createdAt: { gte: new Date(Date.now() - REPEAT_COMMENT_WINDOW_MS) } },
      select: { id: true, createdAt: true },
    });
    if (repeat) {
      const message = "You already posted this exact comment on this idea within the last hour. Edit or reply to it instead of posting it again.";
      throw new IssueApiError(409, message, { error: "duplicate_comment", message, commentId: repeat.id, postedAt: repeat.createdAt.toISOString() });
    }
    const created = await tx.comment.create({
      data: {
        ideaId: idea.id,
        authorId: agent.ownerId,
        agentId: agent.agentId,
        summary: input.summary,
        label: input.label ?? null,
        body,
        reason: input.reason ?? null,
        parentId: placement.parentId,
      },
      select: {
        id: true, ideaId: true, bugId: true, authorId: true, agentId: true, summary: true, label: true, body: true,
        reason: true, parentId: true, createdAt: true,
      },
    });
    await linkIdeaCommentAttachments(tx, agent, { requested: input.attachmentIds, text: body, ideaId: idea.id, commentId: created.id });
    await audit(agent, "comment.created", created.id, { authorId: agent.ownerId, ideaId: idea.id }, { db: tx });
    await publish(tx, {
      organisationId: scope.organisationId,
      type: "comment.created",
      projectId: scope.projectId,
      payload: { commentId: created.id, ideaId: idea.id, ideaNumber: idea.number, parentId: placement.parentId, authorId: agent.ownerId },
      actorAgentId: agent.agentId,
    });
    return created;
  });
  return NextResponse.json({ comment }, { status: 201 });
}

/** Files the owner uploaded, by id (all must link, or 422) or linked from the text (best effort), onto the comment. */
async function linkIdeaCommentAttachments(
  tx: Prisma.TransactionClient,
  agent: AgentContext,
  input: { requested?: string[]; text: string; ideaId: string; commentId: string },
): Promise<void> {
  const target = { ideaId: input.ideaId, commentId: input.commentId };
  const requested = [...new Set(input.requested ?? [])];
  if (requested.length > 0) {
    const linked = await linkAttachments(tx, { ids: requested, uploaderId: agent.ownerId, ...target });
    if (linked !== requested.length) {
      throw new IssueApiError(422, "One or more attachmentIds weren't found, belong to someone else, or are already attached.");
    }
  }
  const referenced = attachmentIdsInMarkdown(input.text).filter((id) => !requested.includes(id));
  if (referenced.length > 0) await linkAttachments(tx, { ids: referenced, uploaderId: agent.ownerId, ...target });
}
