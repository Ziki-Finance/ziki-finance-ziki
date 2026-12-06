import type { IdeaReviewDecision, IdeaReviewState, Prisma } from "@prisma/client";

/**
 * #jev-review: what a list selects to show an idea's review on its row, and whether the viewer may review it there.
 * The list's own scoped client already leaves out ideas in categories the viewer may not see (#category-access).
 */
export const IDEA_REVIEW_SELECT = {
  reviewState: true,
  reviewApprovalsNeeded: true,
  reporterId: true,
  beneficiaryUserId: true,
  createdByAgent: { select: { ownerUserId: true } },
  reviews: { select: { reviewerId: true, decision: true, createdAt: true } },
} satisfies Prisma.IdeaSelect;

type ReviewRow = {
  reviewState: IdeaReviewState | null;
  reviewApprovalsNeeded: number | null;
  reporterId: string;
  beneficiaryUserId: string;
  createdByAgent: { ownerUserId: string } | null;
  reviews: { reviewerId: string; decision: IdeaReviewDecision }[];
};

export function ideaReviewFields(row: ReviewRow, viewerId: string | null) {
  const held = row.reviewState === "needs_review" || row.reviewState === "needs_escalated_review";
  const mine = row.reviews.find((review) => review.reviewerId === viewerId)?.decision ?? null;
  const own = viewerId !== null && (row.reporterId === viewerId || row.beneficiaryUserId === viewerId || row.createdByAgent?.ownerUserId === viewerId);
  return {
    review: held ? { state: row.reviewState, approvals: row.reviews.filter((review) => review.decision === "approve").length, needed: row.reviewApprovalsNeeded } : null,
    canReview: held && viewerId !== null && !own && !mine,
    myReview: mine,
    approved: mine === "approve",
  };
}

/** Held ideas the viewer may review: in review, not theirs, and not reviewed by them yet (the "Needs my review" filter). */
export function needsMyReviewWhere(viewerId: string): Prisma.IdeaWhereInput {
  return {
    reviewState: { in: ["needs_review", "needs_escalated_review"] },
    reporterId: { not: viewerId },
    beneficiaryUserId: { not: viewerId },
    OR: [{ createdByAgentId: null }, { createdByAgent: { ownerUserId: { not: viewerId } } }],
    reviews: { none: { reviewerId: viewerId } },
  };
}
