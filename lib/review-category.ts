/**
 * Why a ticket needs a person (#1708): Jev's second answer when it holds a new ticket for review. Jev gives no text, so
 * each category carries the one line people read: on the ticket, and on its row in Human Review.
 */
export const REVIEW_CATEGORIES = [
  "design_change",
  "new_feature",
  "security",
  "billing",
  "data_loss",
  "unclear",
  "abuse",
  "other",
] as const;

export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number];

/** The criteria Jev chooses by: also the line shown to people. */
export const REVIEW_CATEGORY_MEANING: Record<ReviewCategory, string> = {
  design_change: "Changes the look and feel: layout, navigation, colours, typography, or visible UI beyond a small fix.",
  new_feature: "Adds a capability the product doesn't have yet, or changes its direction or a core user flow.",
  security: "Touches security, sign-in, permissions or privacy.",
  billing: "Touches pricing, payments, credits or billing.",
  data_loss: "Deletes data, or is destructive or hard to undo.",
  unclear: "Unclear, incomplete, possibly off-topic or a duplicate: someone should check what is meant.",
  abuse: "Looks like spam, abuse or something harmful.",
  other: "Needs a person's judgement for another reason.",
};

export const REVIEW_CATEGORY_LABEL: Record<ReviewCategory, string> = {
  design_change: "Design change",
  new_feature: "New feature",
  security: "Security",
  billing: "Billing",
  data_loss: "Data loss",
  unclear: "Unclear",
  abuse: "Abuse or spam",
  other: "Other",
};

export function isReviewCategory(value: unknown): value is ReviewCategory {
  return typeof value === "string" && (REVIEW_CATEGORIES as readonly string[]).includes(value);
}

/** Why Jev held it, from its stored record (`Bug.jevResult`); null when it wasn't held or gave no category. */
export function reviewCategoryOf(jevResult: unknown): ReviewCategory | null {
  if (!jevResult || typeof jevResult !== "object") return null;
  const category = (jevResult as { category?: unknown }).category;
  return isReviewCategory(category) ? category : null;
}
