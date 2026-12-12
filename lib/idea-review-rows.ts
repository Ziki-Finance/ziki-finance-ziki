import type { Prisma, ReviewDecision, Substatus } from "@prisma/client";
import { designLabels, designReviewOf, latestDesignPlan } from "@/lib/design-review";
import { reviewCategoryOf } from "@/lib/review-category";

/**
 * #jev-review: what a list selects to show a Feedback ticket's review on its row, and whether the viewer may review it
 * there. The list's own scoped client already leaves out tickets in categories the viewer may not see
 * (#category-access).
 */
export const IDEA_REVIEW_SELECT = {
  substatus: true,
  reviewApprovalsNeeded: true,
  reviews: { select: { reviewerId: true, decision: true, createdAt: true } },
  // #1708: why Jev held it for a person.
  jevResult: true,
  plans: latestDesignPlan,
} satisfies Prisma.BugSelect;

type ReviewRow = {
  substatus: Substatus;
  reviewApprovalsNeeded: number | null;
  reviews: { reviewerId: string; decision: ReviewDecision }[];
  jevResult?: Prisma.JsonValue;
  plans?: Prisma.BugGetPayload<{ select: { plans: typeof latestDesignPlan } }>["plans"];
};

export function ideaReviewFields(row: ReviewRow, viewerId: string | null) {
  const held = row.substatus === "needs_review" || row.substatus === "needs_escalated_review" || row.substatus === "feedback";
  const design = held && designReviewOf(row.jevResult, "feedback", row.plans?.[0]?.versions[0]);
  const mine = row.reviews.find((review) => review.reviewerId === viewerId)?.decision ?? null;
  return {
    review: held ? { state: row.substatus, approvals: row.reviews.filter((review) => review.decision === "approve").length, needed: row.reviewApprovalsNeeded } : null,
    designLabel: design ? designLabels[design.step] : null,
    canReview: held && viewerId !== null && !mine && !design,
    myReview: mine,
    approved: mine === "approve",
    /** #1708: why Jev held it for a person, while it is held; null when it isn't, or Jev gave no reason. */
    reviewCategory: held ? reviewCategoryOf(row.jevResult) : null,
  };
}

/** Feedback tickets the viewer may review: not reviewed by them yet, their own included (#1643; the "Needs my review" filter). */
export function needsMyReviewWhere(viewerId: string): Prisma.BugWhereInput {
  return {
    substatus: { in: ["needs_review", "needs_escalated_review", "feedback"] },
    reviews: { none: { reviewerId: viewerId } },
  };
}
