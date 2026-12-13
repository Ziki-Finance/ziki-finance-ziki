import { reviewCategoryOf } from "@/lib/review-category";

export const designLabels = {
  requested: "Designs requested",
  provided: "Designs provided",
  changes_requested: "Changes requested",
  resubmitted: "Designs resubmitted",
  approved: "Designs approved",
  waived: "Approved without designs",
} as const;

export const designBrief = "Submit a brief plan. In one or two short sentences, say what changes and why in plain language. Put details below. Build local HTML and CSS mockups and attach named screenshots. Recommend one design. Show separate screens in flow order. Only when a real question is unresolved, group alternatives by naming the screenshots `Screen -- Layout.png` with the same screen name and a different descriptive layout name. Keep comparisons and A/B prompts out of the plan. Reviewers choose inside the viewer. Wait for human approval before implementation.";

export const designFields = {
  id: true, number: true, designChanges: true, resubmitted: true, selectedAttachmentId: true, variantChoices: true, designWaived: true, designApprovedAt: true,
} as const;

export const latestDesignPlan = {
  where: { discardedAt: null },
  orderBy: { createdAt: "desc" }, take: 1,
  select: {
    versions: { orderBy: { number: "desc" }, take: 1, select: { ...designFields, designs: { select: { attachmentId: true } } } },
    approvals: { select: { version: true } },
  },
} as const;

type Version = {
  id: string; number: number; designs: readonly unknown[];
  designChanges: string | null; resubmitted: boolean;
  variantChoices?: string[];
  selectedAttachmentId: string | null; designWaived: boolean; designApprovedAt: Date | null;
};

export type DesignReview = {
  step: keyof typeof designLabels;
  versionId: string | null;
  changes: string | null;
  variantChoices?: string[];
  selectedAttachmentId: string | null;
  waived: boolean;
};

/** Feedback remains the ticket's step. The review shown to people and agents is derived from the exact plan version. */
export function designReviewOf(jev: unknown, status: string, version?: Version): DesignReview | null {
  if (reviewCategoryOf(jev) !== "design_change" || (status !== "feedback" && !version?.designApprovedAt)) return null;
  const step = version?.designApprovedAt ? (version.designWaived ? "waived" : "approved")
    : version?.designChanges ? "changes_requested"
    : !version || version.designs.length === 0 ? "requested"
    : version.resubmitted ? "resubmitted" : "provided";
  return {
    step, versionId: version?.id ?? null, changes: version?.designChanges ?? null,
    variantChoices: version?.variantChoices ?? [],
    selectedAttachmentId: version?.selectedAttachmentId ?? null, waived: version?.designWaived ?? false,
  };
}

export const needsOptions = (review: DesignReview) => !review.waived && (review.step === "requested" || review.step === "changes_requested");

export function designTask(review: DesignReview) {
  if (needsOptions(review)) return (review.changes ? "Read the feedback and replace the previous designs. " : "") + designBrief;
  if (review.step === "approved") return "Implement the reviewed designs in the approved plan.";
  if (review.step === "waived") return "A person waived the mockups. Follow the approved plan.";
  return "Wait for people to approve the plan or request changes. Do not implement yet.";
}
