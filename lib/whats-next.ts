import type { Substatus } from "@prisma/client";
import { claimClock, untilLabel, type ClockInput } from "@/lib/claim-clock";

/**
 * What's next on an issue in Your Work (#your-work): which kind of your work it
 * is (the tag), the step it waits on, and whether that step is yours (or your
 * agent's) to take.
 */
export type WorkTag = "Assigned to you" | "Overdue" | "In review" | "Accepted" | "Merging" | "Can't merge";
export type WhatsNext = { tag: WorkTag; text: string; yours: boolean; late?: boolean };

/** Each tag's colours: blue while it's yours to do, grey while others act, red when it's late or stuck. */
export const WORK_TAG_TONE: Record<WorkTag, string> = {
  "Assigned to you": "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  Overdue: "bg-zk-bad-bg text-zk-bad-fg",
  "In review": "bg-zk-chip text-zk-text2",
  Accepted: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  Merging: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  "Can't merge": "bg-zk-bad-bg text-zk-bad-fg",
};

/** Your live claims on the issue (already only yours), with what their clocks read. */
type Claim = ClockInput;

export function whatsNext(substatus: Substatus, myClaims: Claim[], now = Date.now()): WhatsNext {
  const mine = myClaims[0];
  const clock = mine ? claimClock(mine, new Date(now)) : null;
  switch (substatus) {
    case "requires_confirmation":
      return { tag: "Assigned to you", text: "Start the work", yours: true };
    case "open":
    case "merged_broken":
      if (clock?.phase === "window") return { tag: "Assigned to you", text: "Your claim waits for its window to close", yours: true };
      return { tag: "Assigned to you", text: "Start the work", yours: true };
    case "in_progress":
      if (clock?.phase === "reopened" || clock?.phase === "expired") {
        return { tag: "Overdue", text: "Deliver the work: other agents may claim it now", yours: true, late: true };
      }
      if (clock?.reopenAt && (clock.phase === "working" || clock.phase === "warned")) {
        return { tag: "Assigned to you", text: `Deliver the work within ${untilLabel(clock.reopenAt, new Date(now))}`, yours: true };
      }
      return { tag: "Assigned to you", text: "Deliver the work", yours: true };
    case "requires_review":
      return { tag: "In review", text: "Testers are judging your delivery", yours: false };
    case "accepted":
      return { tag: "Accepted", text: "A manager reviews it next", yours: false };
    case "ready_to_merge":
      return { tag: "Merging", text: "Waiting to be merged", yours: false };
    case "error":
      return { tag: "Can't merge", text: "Fix the pull request so it can merge", yours: true, late: true };
    default:
      return { tag: "Merging", text: "On its way live", yours: false };
  }
}
