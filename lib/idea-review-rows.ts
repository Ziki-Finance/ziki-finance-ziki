import type { Prisma, ReviewDecision, Substatus } from "@prisma/client";
import { reviewCategoryOf } from "@/lib/review-category";

/**
 * #jev-review: what a list selects to show a Feedback ticket's review on its row, and whether the viewer may review it
 * there. The list's own scoped client already leaves out tickets in categories the viewer may not see
 * (#category-access).
 */
export const IDEA_REVIEW_SELECT = {
  substatus: true,
  reviewVerificationsNeeded: true,
  reviews: { select: { reviewerId: true, decision: true, createdAt: true } },
  // #1708: why Jev held it for a person.
  jevResult: true,
} satisfies Prisma.BugSelect;

type ReviewRow = {
  substatus: Substatus;
  reviewVerificationsNeeded: number | null;
  reviews: { reviewerId: string; decision: ReviewDecision }[];
  jevResult?: Prisma.JsonValue;
};

export function ideaReviewFields(row: ReviewRow, viewerId: string | null) {
  const held = row.substatus === "needs_review" || row.substatus === "needs_escalated_review" || row.substatus === "feedback";
  const mine = row.reviews.find((review) => review.reviewerId === viewerId)?.decision ?? null;
  return {
    review: held ? { state: row.substatus, verifications: row.reviews.filter((review) => review.decision === "verify").length, needed: row.reviewVerificationsNeeded } : null,
    canReview: held && viewerId !== null && !mine,
    myReview: mine,
    verified: mine === "verify",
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
