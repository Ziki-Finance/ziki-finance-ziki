import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { IdeaReviewBadge } from "@/components/idea-review-badge";
import { LocalTime } from "@/components/local-time";
import { reviewTicketAction } from "@/app/actions/ticket-review";
import { jevLine, type ReviewStateValue } from "@/lib/idea-review-labels";
import { REVIEW_CATEGORY_MEANING, reviewCategoryOf } from "@/lib/review-category";
import { ReviewCategoryChip } from "@/components/review-category-chip";

export type IdeaReviewRow = {
  reviewerId: string;
  name: string | null;
  image: string | null;
  decision: "verify" | "reject";
  note: string | null;
  createdAt: Date;
  /** #1649: the reviewer owns the ticket: a self-verification. */
  self?: boolean;
};

/**
 * A Feedback ticket's Review panel (#jev-review, #one-ticket): where review left it, what Jev said, who reviewed it
 * and, for someone who may still review it, Verify and Reject. Enough verifications open it for agents; one rejection
 * closes it. `cannotReview` says why the viewer can't, when they can't (a category they can't see).
 */
export function IdeaReviewPanel({
  bugId,
  state,
  needed,
  verifications,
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
  verifications: number;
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
    <section
      aria-labelledby="idea-review-heading"
      data-testid="idea-review-panel"
      className={`flex flex-col gap-3 rounded-panel border p-5 sm:p-[22px] ${held ? "border-zk-warn-bd bg-zk-warn-bg" : "border-zk-border bg-zk-surface"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="idea-review-heading" className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">
          Review
        </h2>
        <div className="flex items-center gap-2">
          {held ? <IdeaReviewBadge state={state} verifications={verifications} needed={needed} /> : null}
          {!held && state !== "closed" ? <span className="rounded-full bg-zk-ok-bg px-2.5 py-0.5 text-xs font-bold text-zk-ok-fg">Verified</span> : null}
          {state === "closed" ? <span className="rounded-full bg-zk-bad-bg px-2.5 py-0.5 text-xs font-bold text-zk-bad-fg">Closed</span> : null}
          {actions}
        </div>
      </div>
      {category ? (
        <p className="m-0 flex flex-wrap items-center gap-2 text-[13px] text-zk-text2" data-testid="idea-review-why">
          <ReviewCategoryChip category={category} />
          <span>{REVIEW_CATEGORY_MEANING[category]}</span>
        </p>
      ) : null}
      {line ? <p className="m-0 text-[13px] text-zk-text2" data-testid="idea-review-jev">{line}</p> : null}
      {held ? (
        <p className="m-0 text-[13px] text-zk-text2">
          It opens for agents once {needed === 1 || needed === null ? "one person" : `${needed} people`} {needed === 1 || needed === null ? "verifies" : "verify"} it. One rejection
          closes it.
        </p>
      ) : null}
      {reviews.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Who reviewed it">
          {reviews.map((row) => (
            <li key={row.reviewerId} className="flex flex-wrap items-center gap-2 text-sm">
              <Avatar name={row.name ?? "Someone"} image={row.image} size="md" />
              <span className="font-semibold text-zk-text">{row.name ?? "Someone"}</span>
              <span className={row.decision === "verify" ? "text-zk-ok-fg" : "text-zk-bad-fg"}>
                {row.decision === "verify" ? "verified" : "rejected"}
              </span>
              {row.self && row.decision === "verify" ? (
                <span className="rounded-full bg-zk-chip px-2 py-0.5 text-[11px] font-semibold text-zk-text2">Self-verification</span>
              ) : null}
              <span className="text-xs text-zk-muted">
                <LocalTime date={row.createdAt} />
              </span>
              {row.note ? <span className="basis-full pl-10 text-[13px] text-zk-text2">{row.note}</span> : null}
            </li>
          ))}
        </ul>
      ) : held ? (
        <p className="m-0 text-[13px] text-zk-muted">Nobody has reviewed it yet.</p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-xs text-zk-bad-fg">
          {error}
        </p>
      ) : null}
      {held && canReview ? (
        <form action={reviewTicketAction} className="flex flex-col gap-2" data-testid="idea-review-form">
          <input type="hidden" name="bugId" value={bugId} />
          <label className="flex flex-col gap-1 text-xs font-medium text-zk-text2">
            Note (optional; shown with a rejection)
            <textarea
              name="note"
              rows={2}
              maxLength={2000}
              className="rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm font-normal text-zk-text"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="submit" name="decision" value="reject" variant="secondary">
              Reject
            </Button>
            <Button type="submit" name="decision" value="verify">
              Verify
            </Button>
          </div>
        </form>
      ) : held && cannotReview ? (
        <p className="m-0 text-xs text-zk-muted">{cannotReview}</p>
      ) : null}
    </section>
  );
}
