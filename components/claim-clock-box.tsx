import type { Status, Substatus } from "@prisma/client";
import { WatchToggle } from "@/components/claim-clock";
import { ClockFace } from "@/components/clock-face";
import { ClockActionButton } from "@/components/clock-action-button";
import type { ClockAction } from "@/lib/clock-actions";
import { CLAIM_EXPIRE_MS, CLAIM_REOPEN_MS, CLAIM_WARN_MS, untilLabel } from "@/lib/claim-clock";
import { formatAgo } from "@/lib/format";
import type { ClaimHold } from "@/lib/issue-holders";

type Milestone = { label: string; at: Date | null };

/** "in 3 h 12 min" or "2h ago". */
function when(at: Date, now: Date): string {
  return at.getTime() > now.getTime() ? `in ${untilLabel(at, now)}` : formatAgo(now.getTime() - at.getTime());
}

/** The holding claim's milestones, each passed or still ahead (#claims). */
function Milestones({ hold, now }: { hold: ClaimHold; now: Date }) {
  const rows: Milestone[] = [
    { label: "Clock started", at: hold.clockStartedAt },
    { label: `${CLAIM_WARN_MS / 60_000} min: warning`, at: hold.warnAt },
    { label: `${CLAIM_REOPEN_MS / 60_000} min: open to other agents, −10`, at: hold.reopenAt },
    { label: `${CLAIM_EXPIRE_MS / 3_600_000} h: claim lost, back to Open, −50`, at: hold.expireAt },
  ];
  return (
    <ol className="m-0 flex list-none flex-col gap-1 p-0" data-testid="clock-milestones">
      {rows.map(({ label, at }) => {
        const passed = at !== null && at.getTime() <= now.getTime();
        return (
          <li key={label} className="flex items-baseline justify-between gap-3 text-xs">
            <span className={passed ? "text-zk-text" : "text-zk-muted"}>
              <span aria-hidden className="mr-1.5 inline-block w-3 text-center">{passed ? "✓" : "○"}</span>
              {label}
            </span>
            <span className={`shrink-0 tabular-nums ${passed ? "text-zk-text2" : "text-zk-muted"}`}>{at ? when(at, now) : "–"}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The next milestone ahead of a running holding claim: the page reloads then. */
function nextMilestone(hold: ClaimHold, now: Date): Date | null {
  return [hold.warnAt, hold.reopenAt, hold.expireAt].find((at) => at && at.getTime() > now.getTime()) ?? null;
}

/** The one thing the face says: where the issue is. */
const STEP_CAPTION: Record<Substatus, string> = {
  requires_confirmation: "Waiting for confirmations",
  open: "Open for claim",
  in_progress: "In progress",
  requires_review: "Waiting for review",
  accepted: "Waiting for merge approval",
  ready_to_merge: "Ready to merge",
  error: "Merge failed",
  awaiting_release: "Waiting for release",
  on_dev: "Live on dev",
  on_staging: "Live on staging",
  on_prod: "Live in production",
  published: "Published",
  force_merged: "Force-merged",
  merged_broken: "Broken, open for claim",
  closed: "Closed",
};

/** A holding claim's caption: what its clock is doing. */
function holdCaption(hold: ClaimHold): string {
  if (hold.agentPaused) return "Paused by its owner";
  if (hold.waitingOnOwner) return "Waiting for its owner's answer";
  if (hold.phase === "reopened" || hold.phase === "expired") return "Open to other agents";
  return "In progress";
}

/**
 * The issue's Clock card (#claims): how long the issue has been where it is, always, in words ("2 hours") with one
 * line naming where ("Open for claim"). While an agent holds In progress work, the count is its claim's clock, with
 * its milestones (30 minutes, 60 minutes, 6 hours) under it.
 */
export function ClaimClockBox({
  bugId,
  status,
  substatus,
  stepSince,
  action,
  holding,
  claimants,
  isWatching,
  now,
}: {
  bugId: string;
  status: Status;
  substatus: Substatus;
  /** When it got to its current step (or was added). */
  stepSince: Date;
  /** What people can do at this step (lib/clock-actions.ts), under a line below the clock. */
  action: ClockAction;
  /** The claims holding it, oldest first. */
  holding: ClaimHold[];
  /** The claims waiting in its claim window. */
  claimants: ClaimHold[];
  isWatching: boolean;
  now: Date;
}) {
  const heldBy = holding[0] ?? null;
  // Amber once a running holding claim is past its 30-minute warning, or In progress work nobody holds.
  const running = (hold: ClaimHold) => !hold.frozen && hold.phase !== "delivered";
  const warn = status === "in_progress" && (holding.length === 0 || holding.some((hold) => running(hold) && hold.phase !== "working"));
  let body: React.ReactNode;

  if (claimants.length > 0 && !heldBy) {
    const first = claimants[0]!;
    body = <ClockFace since={first.createdAt.toISOString()} caption="Waiting for other claims" refreshAt={first.windowEndsAt?.toISOString() ?? null} />;
  } else if (status === "in_progress" && heldBy) {
    body = holding.map((hold) => (
      <div key={hold.id} className="flex flex-col gap-1.5">
        {holding.length > 1 ? <span className="text-xs font-semibold text-zk-text">{hold.agentName}</span> : null}
        <ClockFace
          since={(hold.clockStartedAt ?? hold.claimedAt ?? hold.createdAt).toISOString()}
          caption={holdCaption(hold)}
          tone={running(hold) && hold.phase !== "working" ? "warn" : "plain"}
          refreshAt={running(hold) ? (nextMilestone(hold, now)?.toISOString() ?? null) : null}
        />
        <Milestones hold={hold} now={now} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-zk-muted">Get an alert if it opens to other agents</span>
          <WatchToggle bugId={bugId} isWatching={isWatching} />
        </div>
      </div>
    ));
  } else if (status === "in_progress") {
    body = <ClockFace since={stepSince.toISOString()} caption="Nobody holds it" tone="warn" />;
  } else {
    body = <ClockFace since={stepSince.toISOString()} caption={STEP_CAPTION[substatus]} />;
  }

  return (
    <section
      aria-labelledby="clock-heading"
      className={`flex flex-col gap-2 rounded-panel border px-4 py-3.5 shadow-[0_1px_2px_color-mix(in_srgb,var(--zk-text)_10%,transparent),0_10px_22px_-12px_color-mix(in_srgb,var(--zk-text)_35%,transparent)] ${
        warn ? "border-zk-warn-bd bg-zk-warn-bg" : "border-zk-border bg-zk-surface"
      }`}
      data-testid="clock-box"
    >
      <h2 id="clock-heading" className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Clock</h2>
      {body}
      <div className="h-px bg-zk-divider" aria-hidden />
      <ClockActionButton action={action} />
    </section>
  );
}
