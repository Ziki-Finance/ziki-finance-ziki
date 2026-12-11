import { reviewBadgeLabel, type ReviewStateValue } from "@/lib/idea-review-labels";

/**
 * #jev-review: "Needs review (0 of 1)" or "Needs escalated review (1 of 2)" on an idea held for review, in lists and on
 * its page. Nothing for an idea that isn't held.
 */
export function IdeaReviewBadge({
  state,
  verifications,
  needed,
  className = "",
}: {
  state: ReviewStateValue | null | undefined;
  verifications: number;
  needed: number | null | undefined;
  className?: string;
}) {
  const label = reviewBadgeLabel(state, verifications, needed);
  if (!label) return null;
  const escalated = state === "needs_escalated_review";
  return (
    <span
      data-testid="idea-review-badge"
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${
        escalated ? "bg-zk-bad-bg text-zk-bad-fg" : "bg-zk-warn-bg text-zk-warn-fg"
      } ${className}`}
    >
      {label}
    </span>
  );
}
