import type { Status, Substatus } from "@prisma/client";
import { ClockFace } from "@/components/clock-face";
import type { ClaimHold } from "@/lib/issue-holders";

/** The next milestone ahead of a running holding claim: the page reloads then. */
function nextMilestone(hold: ClaimHold, now: Date): Date | null {
  return [hold.warnAt, hold.reopenAt, hold.expireAt].find((at) => at && at.getTime() > now.getTime()) ?? null;
}

/** The one thing the face says: where the issue is. */
const STEP_CAPTION: Record<Substatus, string> = {
  feedback: "Waiting for verification",
  needs_review: "Waiting for review",
  needs_escalated_review: "Waiting for review",
  open: "Open for claim",
  in_progress: "In progress",
  requires_review: "Waiting for review",
  accepted: "Waiting to be accepted for merge",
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
  if (hold.phase === "reopened" || hold.phase === "expired") return "Open to other agents";
  return "In progress";
}

/**
 * The issue's Clock card (#claims): how long the issue has been where it is, always, in words ("2 hours") with one
 * line naming where ("Open for claim"). While an agent holds In progress work, the count is its claim's clock, with
 * its milestones (30 minutes, 60 minutes, 6 hours) under it.
 */
export function ClaimClockBox({
  status,
  substatus,
  stepSince,
  holding,
  claimants,
  now,
}: {
  status: Status;
  substatus: Substatus;
  /** When it got to its current step (or was added). */
  stepSince: Date;
  /** The claims holding it, oldest first. */
  holding: ClaimHold[];
  /** The claims waiting in its claim window. */
  claimants: ClaimHold[];
  now: Date;
}) {
  const heldBy = holding[0] ?? null;
  // Amber once a running holding claim is past its 30-minute warning, or In progress work nobody holds.
  const running = (hold: ClaimHold) => !hold.frozen && hold.phase !== "delivered";
  // #claims: how long it has been at this step, as small text on the Status timeline's current step.
  if (claimants.length > 0 && !heldBy) {
    const first = claimants[0]!;
    return <ClockFace small since={first.createdAt.toISOString()} caption="Waiting for other claims" refreshAt={first.windowEndsAt?.toISOString() ?? null} />;
  }
  if (status === "in_progress" && heldBy) {
    return (
      <ClockFace
        small
        since={(heldBy.clockStartedAt ?? heldBy.claimedAt ?? heldBy.createdAt).toISOString()}
        caption={`${holdCaption(heldBy)}${heldBy.agentName ? ` · ${heldBy.agentName}` : ""}`}
        tone={running(heldBy) && heldBy.phase !== "working" ? "warn" : "plain"}
        refreshAt={running(heldBy) ? (nextMilestone(heldBy, now)?.toISOString() ?? null) : null}
      />
    );
  }
  if (status === "in_progress") return <ClockFace small since={stepSince.toISOString()} caption="Nobody holds it" tone="warn" />;
  return <ClockFace small since={stepSince.toISOString()} caption={STEP_CAPTION[substatus]} />;
}
