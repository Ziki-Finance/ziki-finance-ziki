import { feedbackProductName } from "@/lib/feedback-product-info";
import { reviewBadgeLabel } from "@/lib/idea-review-labels";
import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { FeedbackPageHeader } from "@/components/feedback-page-header";
import { LocalTime } from "@/components/local-time";
import { RichText } from "@/components/rich-text";
import { FeedbackDetailCopy } from "@/components/feedback-detail-copy";
import { feedbackTextLink } from "@/components/feedback-portal-styles";
import { feedbackSubmitterName } from "@/lib/public-feedback-ideas";
import { publicSubmissionStatus } from "@/lib/public-submission-status";
import { PILL_TONES } from "@/lib/pill-tones";
export const feedbackDetailSelect = {
  number: true, title: true, summary: true, description: true, status: true, reviewState: true, reviewApprovalsNeeded: true, createdAt: true, updatedAt: true,
  reporter: { select: { name: true } }, publicSubmission: { select: { user: { select: { name: true } } } },
  project: { select: { name: true, slug: true, visibility: true, organisation: { select: { name: true, slug: true } } } },
  issue: { select: { number: true, status: true, substatus: true, updatedAt: true } },
  _count: { select: { reviews: { where: { decision: "approve" } } } },
} satisfies Prisma.IdeaSelect;
type Detail = Prisma.IdeaGetPayload<{ select: typeof feedbackDetailSelect }>;
export function FeedbackDetail({ idea, confirmationHref, trackingPath, issueHref, justSubmitted = false }: { idea: Detail; confirmationHref?: string; trackingPath?: string; issueHref?: string; justSubmitted?: boolean }) {
  const productName = feedbackProductName(idea.project);
  // #jev-review: an open idea is either waiting for Jev or held for people to review.
  const reviewLabel = idea.status === "open" ? reviewBadgeLabel(idea.reviewState, idea._count.reviews, idea.reviewApprovalsNeeded) : null;
  const tone = idea.status === "rejected" ? "red" : idea.status === "converted" ? "green" : idea.status === "archived" ? "grey" : "teal";
  return <div className="space-y-4 pb-6">
    <FeedbackPageHeader title={idea.title} identity={productName} description={`${productName} · Idea #${idea.number}`} />
    {justSubmitted ? <p role="status" className="rounded-control bg-zk-ok-bg px-4 py-3 text-sm text-zk-ok-fg">Sent. Keep your tracking link for updates.</p> : null}
    <p className="text-sm text-zk-muted">Submitted by {feedbackSubmitterName(idea)} · <LocalTime date={idea.createdAt} /></p>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6"><h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Description</h2><RichText content={idea.description || idea.summary || ""} className="mt-3 text-sm leading-6 text-zk-text" /></section>
        <section className="space-y-2 rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
          <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Review</h2>
          <p className="text-sm text-zk-text2">Feedback is reviewed before it becomes an issue: automatically, or by the team when it needs a closer look.</p>
          {reviewLabel ? <span className="inline-flex rounded-chip bg-zk-tint px-2 py-1 text-xs font-semibold text-zk-accent">{reviewLabel}</span> : null}
        </section>
      </div>
      <aside className="min-w-0 space-y-4">
        <section className="space-y-3 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5"><h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Status</h2><span className="inline-flex rounded-chip px-2 py-1 text-xs" style={PILL_TONES[tone]}>{publicSubmissionStatus(idea)}</span><p className="text-sm leading-6 text-zk-text2">{idea.status === "open" ? (reviewLabel ? "The team is reviewing it before it becomes an issue." : "Waiting for review.") : idea.status === "rejected" ? "The feedback was reviewed and rejected." : idea.status === "converted" ? "This feedback became an issue." : "This feedback is archived."}</p><div className="border-t border-zk-divider pt-3"><h3 className="text-sm font-medium">Latest update</h3><p className="mt-2 text-sm text-zk-text2">{reviewLabel ?? (idea.status === "open" ? "Feedback received and awaiting review." : publicSubmissionStatus(idea))}</p><p className="mt-1 text-xs text-zk-muted"><LocalTime date={idea.issue?.updatedAt ?? idea.updatedAt} /></p></div>{issueHref ? <Link href={issueHref} className={feedbackTextLink}>View issue #{idea.issue?.number} →</Link> : null}</section>
        {confirmationHref || trackingPath ? <section className="space-y-3 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5"><h2 className="text-base font-medium">Your report</h2>{confirmationHref ? <div><Link href={confirmationHref} className={feedbackTextLink}>View submission confirmation →</Link></div> : null}{trackingPath ? <FeedbackDetailCopy path={trackingPath} /> : null}</section> : null}
      </aside>
    </div>

  </div>;
}
