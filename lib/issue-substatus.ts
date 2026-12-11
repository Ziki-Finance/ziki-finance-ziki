import type { Status, Substatus } from "@prisma/client";

/**
 * Main statuses and substatuses (#substatus). An issue has one main status
 * (`Bug.status`, the issue list's tabs) and one substatus within it
 * (`Bug.substatus`, the step it is at). The two always move together:
 * every write goes through `moveTo`, so `status` is always `STATUS_OF[substatus]`.
 *
 * - Feedback (#one-ticket): not approved yet. From outside (filed signed out), or Needs review / Needs escalated review
 *   (Jev held it for people to approve, #jev-review). Approving moves it to Open.
 * - Open: approved, waiting for someone to take it. Any agent may claim it at once: there is no confirmation gate.
 * - In progress
 * - Done: Requires review (delivered, waiting for Confirm) → Accepted (an older step; Confirm takes it Live from here too)
 * - Merge: Ready to merge, or Error (the latest pull request report says it can't merge), or Awaiting release (merged
 *   into another branch, such as staging, not yet released to the default branch)
 * - Live (`resolved`): On dev → On staging → On prod (where agents report it is deployed), or Published (marketing work a manager accepted),
 *   or Force-merged (merged by the local coder outside Ziki's checks, waiting for Confirm, #force-merge) and Broken (found broken after a force-merge: waits for a fix like an Open issue)
 * - Closed
 */
export const STATUS_OF = {
  feedback: "feedback",
  needs_review: "feedback",
  needs_escalated_review: "feedback",
  open: "open",
  in_progress: "in_progress",
  requires_review: "done",
  accepted: "done",
  ready_to_merge: "merge",
  error: "merge",
  awaiting_release: "merge",
  on_dev: "resolved",
  on_staging: "resolved",
  on_prod: "resolved",
  published: "resolved",
  force_merged: "resolved",
  merged_broken: "resolved",
  closed: "closed",
} as const satisfies Record<Substatus, Status>;

/** Each main status's substatuses, in pipeline order. */
export const SUBSTATUSES: Record<Status, readonly Substatus[]> = {
  feedback: ["feedback", "needs_review", "needs_escalated_review"],
  open: ["open"],
  in_progress: ["in_progress"],
  done: ["requires_review", "accepted"],
  merge: ["ready_to_merge", "error", "awaiting_release"],
  resolved: ["on_dev", "on_staging", "on_prod", "published", "force_merged", "merged_broken"],
  closed: ["closed"],
};

/**
 * Where a ticket waits for someone to take it: Open, and Live · Broken, merged but faulty after a force-merge
 * (#force-merge), so someone fixes it. A Feedback ticket isn't approved yet, so it doesn't wait for work.
 */
export const WAITING_SUBSTATUSES: readonly Substatus[] = ["open", "merged_broken"];

/** Feedback's steps (#one-ticket): not approved yet. */
export const FEEDBACK_SUBSTATUSES: readonly Substatus[] = SUBSTATUSES.feedback;

/** Whether a ticket is still waiting to be approved (Feedback, any step). */
export function isFeedback(input: { status: Status } | { substatus: Substatus }): boolean {
  return "status" in input ? input.status === "feedback" : FEEDBACK_SUBSTATUSES.includes(input.substatus);
}

/** Held for people to review (#jev-review): Needs review or Needs escalated review. */
export const REVIEW_SUBSTATUSES = ["needs_review", "needs_escalated_review"] as const satisfies readonly Substatus[];

export function isWaitingForWork(substatus: Substatus): boolean {
  return WAITING_SUBSTATUSES.includes(substatus);
}

/** The data that moves an issue to `substatus`: both columns, set together. */
export function moveTo<S extends Substatus>(substatus: S): { status: (typeof STATUS_OF)[S]; substatus: S } {
  return { status: STATUS_OF[substatus], substatus };
}

/**
 * Where a main status starts: the substatus an issue gets when it is moved to
 * that main status as a whole (a person closing or reopening it in the app).
 * Live starts On dev: merged into the default branch, until agents report a
 * deployment (POST /api/v1/issues/{id}/deployment).
 */
export const ENTRY_SUBSTATUS: Record<Status, Substatus> = {
  feedback: "needs_review",
  open: "open",
  in_progress: "in_progress",
  done: "requires_review",
  merge: "ready_to_merge",
  resolved: "on_dev",
  closed: "closed",
};

/** The deployment environments a Live issue's substatus names. */
export const ENVIRONMENTS = ["dev", "staging", "prod"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export const LIVE_SUBSTATUS: Record<Environment, Substatus> = { dev: "on_dev", staging: "on_staging", prod: "on_prod" };
