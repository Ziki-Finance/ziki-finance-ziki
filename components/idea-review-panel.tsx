import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { ApprovalButton, ApprovalCard } from "@/components/approval-card";
import { LocalTime } from "@/components/local-time";
import { reviewTicketAction } from "@/app/actions/ticket-review";
import { jevLine, reviewBadgeLabel, type ReviewStateValue } from "@/lib/idea-review-labels";
import { REVIEW_CATEGORY_LABEL, REVIEW_CATEGORY_MEANING, reviewCategoryOf } from "@/lib/review-category";

export type IdeaReviewRow = {
  reviewerId: string;
  name: string | null;
  image: string | null;
  decision: "approve" | "reject";
  note: string | null;
  createdAt: Date;
  /** #1649: the reviewer owns the ticket: a self-approval. */
  self?: boolean;
};

/**
 * A Feedback ticket's Review panel (#jev-review, #one-ticket): where review left it, what Jev said, who reviewed it
 * and, for someone who may still review it, Approve and Reject. Enough approvals open it for agents; one rejection
 * closes it. `cannotReview` says why the viewer can't, when they can't (a category they can't see).
 */
export function IdeaReviewPanel({
  bugId,
  state,
  needed,
  approvals,
  reviews,
  jev,
  canReview,
  cannotReview,
  error,
  actions,
}: {
  bugId: string;
  state: ReviewStateValue | null;
  needed: number | null;
  approvals: number;
  reviews: IdeaReviewRow[];
  jev: { choice?: string | null; confidence?: number | null; reason?: string | null; category?: string | null } | null;
  canReview: boolean;
  cannotReview?: string | null;
  error?: string | null;
  /** The owner's ⋯ menu (#owner-control), beside the heading. */
  actions?: ReactNode;
}) {
  const held = state === "feedback" || state === "needs_review" || state === "needs_escalated_review";
  const line = jevLine(jev);
  // #1708: why Jev held it for a person.
  const category = held ? reviewCategoryOf(jev) : null;
  return (
    <ApprovalCard actions={actions}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {category ? <strong className="font-semibold">{REVIEW_CATEGORY_LABEL[category]}</strong> : null}
        <span className="text-xs text-zk-muted">
          {held ? reviewBadgeLabel(state, approvals, needed) : state === "closed" ? "Closed" : "Approved"}
        </span>
      </div>
      {category || line || reviews.length ? (
        <details className="text-xs text-zk-text2">
          <summary className="cursor-pointer font-medium text-zk-accent">Review details</summary>
          {category ? <p className="mt-2" data-testid="idea-review-why">{REVIEW_CATEGORY_MEANING[category]}</p> : null}
          {line ? <p className="mt-2" data-testid="idea-review-jev">{line}</p> : null}
          {reviews.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Who reviewed it">
              {reviews.map((row) => (
                <li key={row.reviewerId} className="flex flex-wrap items-center gap-2 text-sm">
                  <Avatar name={row.name ?? "Someone"} image={row.image} size="md" />
                  <span className="font-semibold text-zk-text">{row.name ?? "Someone"}</span>
                  <span className={row.decision === "approve" ? "text-zk-ok-fg" : "text-zk-bad-fg"}>
                    {row.decision === "approve" ? "approved" : "rejected"}
                  </span>
                  {row.self && row.decision === "approve" ? (
                    <span className="rounded-full bg-zk-chip px-2 py-0.5 text-[11px] font-semibold text-zk-text2">Self-approval</span>
                  ) : null}
                  <span className="text-xs text-zk-muted">
                    <LocalTime date={row.createdAt} />
                  </span>
                  {row.note ? <span className="basis-full pl-10 text-[13px] text-zk-text2">{row.note}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </details>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-xs text-zk-bad-fg">
          {error}
        </p>
      ) : null}
      {held && canReview ? (
        <form action={reviewTicketAction} className="flex flex-col gap-2" data-testid="idea-review-form">
          <input type="hidden" name="bugId" value={bugId} />
          <details className="text-xs text-zk-text2">
            <summary className="cursor-pointer font-medium text-zk-accent">Add a note</summary>
            <textarea name="note" aria-label="Review note" rows={2} maxLength={2000}
              className="mt-2 w-full rounded-control border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text" />
          </details>
          <p className="m-0 text-xs text-zk-muted">One rejection closes the ticket.</p>
          <div className="flex flex-wrap gap-2">
            <Button className="h-8! px-3! text-xs!" type="submit" name="decision" value="reject" variant="secondary">
              Reject
            </Button>
            <ApprovalButton type="submit" name="decision" value="approve" />
          </div>
        </form>
      ) : held && cannotReview ? (
        <p className="m-0 text-xs text-zk-muted">{cannotReview}</p>
      ) : null}
    </ApprovalCard>
  );
}
