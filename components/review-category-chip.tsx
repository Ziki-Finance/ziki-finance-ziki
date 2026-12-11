import { REVIEW_CATEGORY_LABEL, REVIEW_CATEGORY_MEANING, type ReviewCategory } from "@/lib/review-category";

/**
 * Why Jev held a ticket for a person (#1708): "Design change", with the one line it means on hover. Shown on its row in
 * Human Review and on the ticket.
 */
export function ReviewCategoryChip({ category, className = "" }: { category: ReviewCategory; className?: string }) {
  return (
    <span
      data-testid="review-category"
      title={REVIEW_CATEGORY_MEANING[category]}
      className={`inline-flex shrink-0 items-center rounded-full bg-zk-warn-bg px-2 py-0.5 text-[11.5px] font-semibold text-zk-warn-fg ${className}`}
    >
      {REVIEW_CATEGORY_LABEL[category]}
    </span>
  );
}
