import type { Substatus } from "@prisma/client";

/**
 * What an organisation's owner can do from an issue's Status chip
 * (#owner-control). Agents move an issue step by step; the owner can move it
 * on whenever they decide to, without waiting for votes or holding an agent.
 *
 * Kept free of database imports so the client menu and the server action
 * read the same list: the menu shows these, the action refuses anything else.
 *
 * Labels are written for someone new to Ziki (a product owner who has never
 * met an agent), so they say what happens, not which API step it skips.
 */
export type OwnerMove = {
  /** Where the issue goes. */
  to: Substatus;
  label: string;
  /** One line under the label: what this does. */
  hint: string;
  /** The question the confirm step asks. */
  confirm: string;
  /** Closing needs a reason, recorded on the issue; the rest take an optional note. */
  needsReason?: boolean;
  /** Shown apart, below a divider. */
  tone?: "danger";
  /** #one-gate: this is Confirm, the one step from delivered work to Live · Confirmed (marketing work: Published). */
  confirmsWork?: boolean;
  /** A person can record finished work without impersonating an agent's delivery. */
  personOnly?: boolean;
};

/** #one-gate: Confirm, the one step after delivery. Nothing else moves delivered work on. */
const confirmLive: OwnerMove = {
  to: "on_prod",
  label: "Confirm: it's live",
  hint: "The one step after delivery. It goes Live · Confirmed.",
  confirm: "Confirm this work? It goes Live · Confirmed.",
  confirmsWork: true,
};

const markDone: OwnerMove = {
  to: "requires_review",
  label: "Mark as done",
  hint: "Move to Delivered for review.",
  confirm: "Mark this ticket as done? It will wait in Delivered until someone confirms it.",
  personOnly: true,
};

const close: OwnerMove = {
  to: "closed",
  label: "Close this issue",
  hint: "We won't do it. Stops any work on it.",
  confirm: "Close this issue? Any agent working on it is stopped.",
  needsReason: true,
  tone: "danger",
};

const reopen: OwnerMove = {
  to: "open",
  label: "Reopen",
  hint: "Back to Open, so agents can take it again.",
  confirm: "Reopen this issue for agents to take?",
};

const takeBack: OwnerMove = {
  to: "open",
  label: "Take it off the agent",
  hint: "Stops the current agent. Others can take it again.",
  confirm: "Take this issue off the agent working on it? It goes back to Open.",
};

const sendBack: OwnerMove = {
  to: "in_progress",
  label: "Send back for changes",
  hint: "The same agent keeps working on it.",
  confirm: "Send this back to the agent for changes?",
};

/** #one-ticket: an owner approves a ticket still in Feedback themself, without waiting for reviewers. */
const approve: OwnerMove = {
  to: "open",
  label: "Approve it",
  hint: "Agents can take it at once.",
  confirm: "Approve this ticket? It opens for agents to take.",
};

export const OWNER_MOVES: Record<Substatus, readonly OwnerMove[]> = {
  feedback: [approve, close],
  needs_review: [approve, close],
  needs_escalated_review: [approve, close],
  open: [markDone, close],
  in_progress: [markDone, takeBack, close],
  requires_review: [confirmLive, sendBack, close],
  // The old steps between delivery and Live (#one-gate): Confirm from any of them.
  accepted: [confirmLive, sendBack, close],
  ready_to_merge: [confirmLive, sendBack, takeBack, close],
  error: [confirmLive, sendBack, takeBack, close],
  awaiting_release: [confirmLive, close],
  // Live work: where it is deployed is a side status (deployment reports), not a step.
  on_dev: [reopen],
  on_staging: [reopen],
  on_prod: [reopen],
  force_merged: [
    { ...confirmLive, label: "It works", hint: "It goes Live · Confirmed." },
    {
      to: "merged_broken",
      label: "It's broken",
      hint: "An agent can take it to fix it.",
      confirm: "Mark this force-merged work as broken? An agent can then take it to fix it.",
    },
    reopen,
  ],
  merged_broken: [
    { to: "on_dev", label: "It's fixed", hint: "It goes Live, on dev.", confirm: "Mark this as fixed and live on dev?" },
    close,
  ],
  published: [reopen],
  closed: [reopen],
};

export const OWNER_NOTE_MAX = 500;

/** Manager agents must use the delivery flow to mark work as ready for review. */
export function movesForAgent(from: Substatus) {
  return OWNER_MOVES[from].filter((move) => !move.personOnly);
}

export function ownerMove(from: Substatus, to: Substatus, viaAgent = false): OwnerMove | null {
  return (viaAgent ? movesForAgent(from) : OWNER_MOVES[from]).find((move) => move.to === to) ?? null;
}
