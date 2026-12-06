"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { IdeaReviewDecision } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { withdrawIdea } from "@/lib/agent-api/idea-decisions";
import { ideaPath, projectPath, refOf } from "@/lib/project-paths";
import { IssueApiError } from "@/lib/agent-api/errors";
import { ACTION_RATE_LIMITS, consumeRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { recordIdeaReview } from "@/lib/idea-review";

/**
 * The idea's owner withdraws their own open idea from its page
 * (#idea-withdraw): the same core as `POST /api/v1/ideas/{id}/withdraw`, so
 * only the owner may and only while it is open. It is archived with reason
 * `withdrawn`. Returns an error message, or nothing when it worked.
 */
export async function withdrawIdeaFromPage(ideaId: string): Promise<{ ok?: true; error?: string }> {
  const user = await requireUser();
  const userId = user.id;
  const limit = await consumeRateLimit(`idea-withdraw:${userId}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };

  const organisationId = await currentOrganisationIdFor(userId);
  if (!organisationId || typeof ideaId !== "string" || !ideaId) return { error: "Idea not found" };
  const idea = await prisma.idea.findFirst({
    where: { id: ideaId, organisationId, isDeleted: false },
    select: { id: true, number: true, projectId: true },
  });
  if (!idea) return { error: "Idea not found" };

  try {
    await withdrawIdea({ organisationId, userId, agentId: null }, idea.projectId, idea.id);
    revalidatePath("/[org]/[project]", "layout");
    return { ok: true };
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    console.error("[idea-withdraw] failed", error);
    return { error: "Could not withdraw the idea. Please try again." };
  }
}

/** The idea page's Withdraw form posts here, with the idea's id in `ideaId`. */
export async function withdrawIdeaAction(formData: FormData): Promise<void> {
  const ideaId = formData.get("ideaId");
  await withdrawIdeaFromPage(typeof ideaId === "string" ? ideaId : "");
}

/**
 * #jev-review: a person approves or rejects an idea held for review, from its page. Enough approvals make it an issue
 * (they land on the issue); one rejection rejects it. The filer can't review their own idea, and each person counts
 * once (lib/idea-review.ts). Any of the person's organisations: not scoped by the active-organisation cookie, as a tab
 * may be open on another one.
 */
export async function reviewIdeaAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const ideaId = String(formData.get("ideaId") ?? "");
  const raw = String(formData.get("decision") ?? "");
  const decision: IdeaReviewDecision | null = raw === "approve" || raw === "reject" ? raw : null;
  const note = formData.get("note")?.toString() ?? null;
  const idea = ideaId
    ? await prisma.idea.findFirst({
        where: {
          id: ideaId,
          isDeleted: false,
          ...(user.role === "super_admin"
            ? {}
            : { OR: [{ organisation: { memberships: { some: { userId: user.id } } } }, { project: { memberships: { some: { userId: user.id } } } }] }),
        },
        select: { id: true, number: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } },
      })
    : null;
  if (!idea || !decision) return;
  const back = ideaPath(refOf(idea.project), idea.number);
  const limit = await consumeRateLimit(`idea-review:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) redirect(`${back}?error=${encodeURIComponent(RATE_LIMIT_MESSAGE)}`);
  let issueNumber: number | null = null;
  try {
    const result = await recordIdeaReview({ user, ideaId: idea.id, decision, note });
    issueNumber = result.issue?.number ?? null;
  } catch (error) {
    if (!(error instanceof IssueApiError)) console.error("[idea-review] failed", error);
    redirect(`${back}?error=${encodeURIComponent(error instanceof IssueApiError ? error.message : "Could not record your review. Please try again.")}`);
  }
  revalidatePath("/[org]/[project]", "layout");
  redirect(issueNumber ? projectPath(refOf(idea.project), `/${issueNumber}`) : back);
}

export type QuickReviewResult = { ok?: true; error?: string; state?: string; approvals?: number; needed?: number; issueNumber?: number | null };

/**
 * #jev-review: one tap to approve (or reject) an idea held for review, from a list or card. The same rules as the
 * idea page's Review panel. Answers with where the idea is now.
 */
export async function quickReviewIdeaAction(ideaId: string, decision: IdeaReviewDecision): Promise<QuickReviewResult> {
  const user = await requireUser();
  if (typeof ideaId !== "string" || !ideaId || (decision !== "approve" && decision !== "reject")) return { error: "Idea not found" };
  // One-tap Approve has no rate limit, so a person can approve a list of ideas in a row; a rejection keeps it.
  if (decision !== "approve") {
    const limit = await consumeRateLimit(`idea-review:${user.id}`, ACTION_RATE_LIMITS.addComment);
    if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  }
  const idea = await prisma.idea.findFirst({
    where: {
      id: ideaId,
      isDeleted: false,
      ...(user.role === "super_admin"
        ? {}
        : { OR: [{ organisation: { memberships: { some: { userId: user.id } } } }, { project: { memberships: { some: { userId: user.id } } } }] }),
    },
    select: { id: true },
  });
  if (!idea) return { error: "Idea not found" };
  try {
    const result = await recordIdeaReview({ user, ideaId: idea.id, decision });
    revalidatePath("/[org]/[project]", "layout");
    return { ok: true, state: result.state, approvals: result.approvals, needed: result.needed, issueNumber: result.issue?.number ?? null };
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    console.error("[idea-review] failed", error);
    return { error: "Could not record your review. Please try again." };
  }
}
