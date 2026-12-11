import type { Status, Substatus } from "@prisma/client";
import { STATUS_OF, SUBSTATUSES } from "@/lib/issue-substatus";

/**
 * #1706: what Delivered means, said wherever the status is shown: the work has a pull request and is ready for other
 * agents to review. It is never "finished": Live is.
 */
export const DELIVERED_MEANING = "An agent has a pull request for it and it is ready for review.";

/** Main statuses (#substatus): the issue list's tabs. The stored `done` status reads Delivered (#1706). */
export const statusLabel: Record<Status, string> = {
  feedback: "Feedback",
  open: "Open",
  in_progress: "In progress",
  done: "Delivered",
  merge: "Merge",
  resolved: "Live",
  closed: "Closed",
};

export const statusLabels = statusLabel;

export const substatusLabel: Record<Substatus, string> = {
  feedback: "From outside",
  needs_review: "Needs review",
  needs_escalated_review: "Needs escalated review",
  open: "Open",
  in_progress: "In progress",
  requires_review: "Waiting for Confirm",
  accepted: "Verified",
  ready_to_merge: "Ready to merge",
  error: "Error",
  awaiting_release: "Awaiting release",
  on_dev: "On dev",
  on_staging: "On staging",
  on_prod: "On prod",
  published: "Published",
  force_merged: "Force-merged",
  merged_broken: "Broken",
  closed: "Closed",
};

/**
 * An issue's status as one label: "Feedback · Needs review", or just the
 * main status where it has a single substatus ("Closed", "In progress").
 */
export function stateLabel(substatus: Substatus): string {
  const status = STATUS_OF[substatus];
  return SUBSTATUSES[status].length > 1 ? `${statusLabel[status]} · ${substatusLabel[substatus]}` : statusLabel[status];
}

export const statusClass: Record<Status, string> = {
  feedback: "bg-amber-100 text-amber-950",
  open: "bg-sky-100 text-sky-950",
  in_progress: "bg-violet-100 text-violet-950",
  done: "bg-indigo-100 text-indigo-950",
  merge: "bg-teal-100 text-teal-950",
  resolved: "bg-emerald-100 text-emerald-950",
  closed: "bg-zinc-100 text-zinc-800",
};

/** A substatus's badge colour: its main status's, with the steps that wait on someone picked out. */
export const substatusClass: Record<Substatus, string> = {
  feedback: statusClass.feedback,
  needs_review: statusClass.feedback,
  needs_escalated_review: "bg-orange-100 text-orange-950",
  open: statusClass.open,
  in_progress: statusClass.in_progress,
  requires_review: "bg-purple-100 text-purple-950",
  accepted: statusClass.done,
  ready_to_merge: statusClass.merge,
  error: "bg-rose-100 text-rose-950",
  awaiting_release: "bg-amber-100 text-amber-950",
  on_dev: statusClass.resolved,
  on_staging: statusClass.resolved,
  on_prod: statusClass.resolved,
  published: statusClass.resolved,
  force_merged: "bg-amber-100 text-amber-950",
  merged_broken: "bg-rose-100 text-rose-950",
  closed: statusClass.closed,
};

/** Marks the bug's reporter wherever their name appears on the bug page. */
export const authorBadgeClass = "bg-teal-100 text-teal-950";
