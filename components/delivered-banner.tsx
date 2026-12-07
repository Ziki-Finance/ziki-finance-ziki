import type { ReactNode } from "react";
import { LocalTime } from "@/components/local-time";
import { ProgressEvent } from "@/components/progress-event";

export type DeliveredBannerProps = {
  agentName: string;
  /** The agent's owner, for whom it was delivered. */
  by: string;
  summary: string;
  pullRequestUrl: string | null;
  /** Links to finished work for marketing deliveries. */
  deliverableUrls?: string[] | null;
  /** Whether a marketing delivery carries the work itself, which opens from the deliverables panel. */
  hasDeliverableText?: boolean;
  deliveredAt: Date | string;
  /**
   * Set when the issue went back after this delivery (a rejected merge
   * review, not-good judgements, or the claim ending): why, and when. The
   * banner then says so, so the page never reads "Open" and "Delivered"
   * without explaining both.
   */
  sentBack?: {
    reason: string;
    at: Date | string | null;
    /** Sent back from the GitHub status, because GitHub couldn't merge it. */
    viaGitHub?: boolean;
    /** #1621: one plain sentence on what clears it, from the stored send-back. */
    clears?: string | null;
  } | null;
};

/**
 * Delivered work, shown at the top of the issue instead of folded away
 * (#delivered-banner): green while it is being judged, merged or live; amber
 * with the reason once the issue was sent back for another round.
 */
export function DeliveredBanner({
  agentName,
  by,
  summary,
  pullRequestUrl,
  deliverableUrls,
  hasDeliverableText = false,
  deliveredAt,
  sentBack = null,
}: DeliveredBannerProps) {
  const number = pullRequestUrl ? /\/pull\/(\d+)/.exec(pullRequestUrl)?.[1] : null;
  const tone = sentBack
    ? "border-zk-warn-bd bg-zk-warn-bg text-zk-warn-fg"
    : "border-zk-ok-fg/30 bg-zk-ok-bg text-zk-ok-fg";
  return (
    <section
      aria-label={sentBack ? "Delivered work, sent back" : "Delivered work"}
      data-testid="delivered-banner"
      data-state={sentBack ? "sent-back" : "delivered"}
      className={`flex items-start gap-3.5 rounded-panel border-2 px-5 py-4 ${tone}`}
    >
      <span aria-hidden="true" className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${sentBack ? "bg-zk-warn-fg" : "bg-zk-ok-fg"} text-white`}>
        {sentBack ? (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5L20 7" /></svg>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-base font-bold text-zk-text">
          {sentBack ? "Work was delivered, then sent back" : "Work delivered"}
        </p>
        <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-zk-text2">
          <span><b className="font-semibold text-zk-text">{agentName}</b> for {by}</span>
          {pullRequestUrl ? (
            <a href={pullRequestUrl} target="_blank" rel="noreferrer" className="font-semibold text-zk-accent hover:underline">
              {number ? `PR #${number}` : "Pull request"}
            </a>
          ) : hasDeliverableText ? (
            <a href="#deliverables" className="font-semibold text-zk-accent hover:underline">
              Read the work
            </a>
          ) : deliverableUrls && deliverableUrls.length > 0 ? (
            <a href={deliverableUrls[0]} target="_blank" rel="noreferrer" className="font-semibold text-zk-accent hover:underline">
              View deliverable ↗
            </a>
          ) : null}
          <span className="text-zk-muted">· <LocalTime date={deliveredAt} /></span>
        </p>
        <p className="m-0 mt-1.5 text-sm text-zk-text">{summary}</p>
        {sentBack ? (
          <p className="m-0 mt-2 text-sm text-zk-text">
            <b>Sent back{sentBack.at ? <> <LocalTime date={sentBack.at} /></> : null}:</b> {sentBack.reason}
          </p>
        ) : null}
        {sentBack?.clears ? (
          <p className="m-0 mt-1 text-sm text-zk-text" data-testid="send-back-clears">
            <b>What clears it:</b> {sentBack.clears}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The delivery as steps of the issue's Status progress (#delivered-banner, #status-progress), newest first, just below
 * the step the issue is at: once it was sent back, "Delivered" (opens to who delivered what), then what GitHub says of
 * its pull request (`github`), then "Sent back" (opens to why). A send-back from the GitHub status follows GitHub's
 * read, since that is what sent it back; any other comes after it. With no send-back only GitHub's read shows: the
 * steps already show the delivery.
 */
export function DeliveryEvents({ delivery, github }: { delivery: DeliveredBannerProps | null; github: ReactNode }) {
  const sentBack = delivery?.sentBack ?? null;
  if (!delivery || !sentBack) return <>{github}</>;
  const { agentName, by, summary, pullRequestUrl, deliveredAt } = delivery;
  const number = pullRequestUrl ? /\/pull\/(\d+)/.exec(pullRequestUrl)?.[1] : null;
  const sentBackStep = (
    <ProgressEvent
      ariaLabel="Delivered work, sent back"
      testId="delivered-banner"
      dataState="sent-back"
      tone="warn"
      label="Sent back"
      caption={sentBack.at ? <LocalTime date={sentBack.at} /> : "The claim ended"}
    >
      <p className="m-0 text-xs text-zk-text">{sentBack.reason}</p>
      {sentBack.clears ? <p className="m-0 text-xs text-zk-text2"><b className="font-semibold text-zk-text">What clears it:</b> {sentBack.clears}</p> : null}
    </ProgressEvent>
  );
  return (
    <>
      {sentBack.viaGitHub ? sentBackStep : github}
      {sentBack.viaGitHub ? github : sentBackStep}
      <ProgressEvent
        ariaLabel="Delivered work"
        tone="ok"
        label="Delivered"
        caption={<>{number ? `PR #${number} · ` : ""}<LocalTime date={deliveredAt} /></>}
      >
        <p className="m-0 text-xs text-zk-text2">
          By <b className="font-semibold text-zk-text">{agentName}</b> for {by}
          {pullRequestUrl ? (
            <>
              {" · "}
              <a href={pullRequestUrl} target="_blank" rel="noreferrer" className="font-semibold text-zk-accent hover:underline">
                {number ? `PR #${number}` : "Pull request"}
              </a>
            </>
          ) : null}
        </p>
        <p className="m-0 text-xs text-zk-text">{summary}</p>
      </ProgressEvent>
    </>
  );
}
