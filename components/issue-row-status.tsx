import type { IssueStage } from "@/lib/issue-stage";
import { PILL_TONES } from "@/lib/pill-tones";
import type { MergePath } from "@/lib/merge-history";
import { MergePathChips } from "@/components/merge-path";
import { ElapsedTime } from "@/components/elapsed-time";
import { closedLabel } from "@/lib/close-reasons";
import type { Substatus } from "@prisma/client";
import { substatusLabel } from "@/lib/labels";

const icon = "h-3 w-3 shrink-0";

function Svg({ children, className = icon }: { children: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {children}
    </svg>
  );
}

const CheckIcon = ({ className }: { className?: string }) => <Svg className={className}><path d="m5 12 4.5 4.5L19 7" /></Svg>;
const BotIcon = () => <Svg><rect x="4" y="8" width="16" height="12" rx="3" /><path d="M12 4v4M9 14h.01M15 14h.01" /></Svg>;
const ClockIcon = () => <Svg className="h-2.5 w-2.5 shrink-0"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>;

const BulbIcon = () => (
  <Svg>
    <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3Z" />
  </Svg>
);

/** A hammer that taps, in place of the word "working". Still under reduced motion. */
function HammeringIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`hammering ${icon}`}>
      <g className="hammering-head">
        <path d="m15 12-8.4 8.4a2.1 2.1 0 1 1-3-3L12 9" />
        <path d="M17.6 15 22 10.6M20.9 11.7 12.3 3.1a1 1 0 0 0-1.4 0L9.6 4.4a1 1 0 0 0 0 1.4l8.6 8.6a1 1 0 0 0 1.4 0l1.3-1.3a1 1 0 0 0 0-1.4Z" />
      </g>
    </svg>
  );
}
const ReadyIcon = () => <Svg><path d="m14 13-7.5 7.5a2.1 2.1 0 0 1-3-3L11 10M16 16l6-6M8 8l6-6M9 7l8 8M21 11l-8-8" /></Svg>;


export type IssueRowWork = {
  /** The person the work is for (the agent's owner), or the assignee. */
  person: string | null;
  /** When the active claim started; null when unknown. */
  since: Date | null;
  /** Claimed in a claim window that hasn't closed yet (#claims): nobody holds it yet. */
  waiting?: boolean;
  /** How many other agents have a claim on it too. */
  others?: number;
};

/** The row's status as a soft, tinted pill (lib/pill-tones.ts). */
const PILL = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold leading-4";
const TONE = PILL_TONES;

/**
 * One line saying where an issue stands: Idea (with its score), Requires confirmation
 * (bots), Ready to take, who is working on it and for how long, Delivered, Done, Ready to merge,
 * or Live / Closed. A live fix shows its dev → staging → main chips from merge history instead.
 */
export function IssueRowStatus({
  substatus,
  stage,
  botConfirmations,
  work,
  mergePath,
  confirmed = false,
  closeReason = null,
}: {
  /** The issue's substatus (#substatus): the row says which step of its status it is at. */
  substatus: string;
  /** Why a closed issue was closed (#close-reasons): shown as "Closed: not reproducible". */
  closeReason?: string | null;
  stage: IssueStage | undefined;
  botConfirmations: number;
  /** Requires confirmation: enough independent people confirmed it (the one rule). */
  confirmed?: boolean;
  work: IssueRowWork | null;
  /** Where the merged fix has got to; null or absent before it merges. */
  mergePath?: MergePath | null;
}) {
  const live = substatus === "on_dev" || substatus === "on_staging" || substatus === "on_prod" || substatus === "published";
  const finished = live || substatus === "closed";
  if (mergePath && finished) {
    return <MergePathChips path={mergePath} compact />;
  }
  if (finished) {
    return (
      <span className={`issue-row-status ${PILL}`} style={live ? TONE.green : TONE.grey}>
        <CheckIcon /> {live ? substatusLabel[substatus as Substatus] : closedLabel(closeReason)}
      </span>
    );
  }
  if (substatus === "requires_review") {
    return (
      <span className={`issue-row-status ${PILL}`} style={TONE.purple}>
        <CheckIcon /> Requires review
      </span>
    );
  }
  if (substatus === "accepted") {
    return (
      <span className={`issue-row-status ${PILL}`} style={TONE.cyan}>
        <CheckIcon /> Accepted
      </span>
    );
  }
  if (substatus === "ready_to_merge") {
    return (
      <span className={`issue-row-status ${PILL}`} style={TONE.green}>
        <CheckIcon /> Ready to merge
      </span>
    );
  }
  // #force-merge: merged by its author without Ziki's checks, waiting for judgements; or judged faulty, needing a fix.
  if (substatus === "force_merged") {
    return (
      <span className={`issue-row-status ${PILL}`} style={TONE.yellow}>
        <CheckIcon /> Force-merged
      </span>
    );
  }
  if (substatus === "merged_broken") {
    return (
      <span className={`issue-row-status ${PILL}`} style={TONE.red}>
        Broken
      </span>
    );
  }
  if (substatus === "error") {
    return (
      <span className={`issue-row-status ${PILL}`} style={TONE.red}>
        Error
      </span>
    );
  }
  if (work) {
    // Two lines: a working hammer and who, then how long.
    return (
      <span className="issue-row-status inline-flex min-w-0 flex-col items-start gap-0.5">
        <span className={`${PILL} min-w-0 max-w-[11rem]`} style={work.waiting ? TONE.grey : TONE.teal}>
          <HammeringIcon />
          <span className="truncate">{work.person ?? "Someone"}</span>
          {work.others ? <span className="shrink-0">+{work.others}</span> : null}
          <span className="sr-only">{work.waiting ? "claimed it, waiting for the claim window to close" : "is working on it"}</span>
        </span>
        {work.waiting ? (
          <span className="pl-5 text-[11px] text-zk-muted">waiting</span>
        ) : work.since ? (
          <span className="inline-flex items-center gap-0.5 pl-5 text-[11px] tabular-nums text-zk-muted">
            <ClockIcon />
            <ElapsedTime since={work.since} />
          </span>
        ) : null}
      </span>
    );
  }
  if (stage === "ready") {
    return (
      // Open and nobody holds it: waiting for an agent to take it.
      <span className={`issue-row-status ${PILL}`} style={TONE.green} data-testid="row-ready-status">
        <ReadyIcon /> Ready to take
      </span>
    );
  }
  if (stage === "confirming" && confirmed) {
    // Enough people confirmed it; it moves to Open as the agents carry on.
    const bots = `${botConfirmations} ${botConfirmations === 1 ? "person" : "people"}`;
    return (
      <span className={`issue-row-status ${PILL}`} style={TONE.green} title={`Confirmed by ${bots}`}>
        <CheckIcon /> Confirmed
      </span>
    );
  }
  if (stage === "confirming") {
    // An issue now; it is Ready to take once enough independent people (or their agents) confirm it.
    const bots = `${botConfirmations} ${botConfirmations === 1 ? "person" : "people"}`;
    return (
      <span
        className={`issue-row-status ${PILL}`}
        style={TONE.blue}
        title={`Confirmed by ${bots} so far`}
      >
        <BotIcon />
        <span>Awaiting Confirmation</span>
        <span className="sr-only"> Confirmed by {bots}.</span>
      </span>
    );
  }
  return <span className={`issue-row-status ${PILL}`} style={TONE.grey}>Open</span>;
}

/**
 * Where an idea stands on its row (#jev-review): archived, rejected, waiting for review (with how many approvals it
 * has), or a plain idea.
 */
export function IdeaRowStatus({
  rejected = false,
  archived = null,
  review = null,
}: {
  rejected?: boolean;
  /** A manager agent archived it (#idea-archive): the reason in words. */
  archived?: string | null;
  /** Its review, when it is held for one. */
  review?: { state: string | null; approvals: number; needed: number | null } | null;
}) {
  if (archived) {
    return (
      <span className="issue-row-status inline-flex items-center gap-1 font-semibold text-zk-muted" title={`Archived: ${archived}`}>
        <Svg><path d="M3 7h18M5 7v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7M9 11h6M4 4h16v3H4z" /></Svg> Archived{" "}
        <span className="font-normal">({archived})</span>
      </span>
    );
  }
  if (rejected) {
    return (
      <span className="issue-row-status inline-flex items-center gap-1 font-semibold text-zk-bad-fg" title="Rejected">
        <Svg><path d="M18 6 6 18M6 6l12 12" /></Svg> Idea rejected
      </span>
    );
  }
  if (review && (review.state === "needs_review" || review.state === "needs_escalated_review")) {
    const escalated = review.state === "needs_escalated_review";
    return (
      <span
        className={`issue-row-status inline-flex items-center gap-1 font-semibold ${escalated ? "text-zk-bad-fg" : "text-zk-warn-fg"}`}
        title={`${escalated ? "Needs escalated review" : "Needs review"}: ${review.approvals} of ${review.needed ?? 1} approvals`}
      >
        <span className="text-amber-400"><BulbIcon /></span> {escalated ? "Escalated review" : "Review"}{" "}
        <span className="tabular-nums font-normal">({review.approvals} of {review.needed ?? 1})</span>
      </span>
    );
  }
  return (
    <span className="issue-row-status inline-flex items-center gap-1 text-zk-text2">
      <span className="text-amber-400"><BulbIcon /></span> Idea
    </span>
  );
}
