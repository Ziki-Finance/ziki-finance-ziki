import type { Status, Substatus } from "@prisma/client";
import { stateLabel, statusLabel } from "@/lib/labels";

/**
 * Where a piece of public feedback stands, as the feedback portal says it (#one-ticket): waiting in Feedback, verified
 * (a ticket agents work on), turned down, or closed for another reason.
 */
export type FeedbackStatus = "open" | "converted" | "rejected" | "archived";

export function feedbackStatusOf(ticket: { status: Status; closeReason: string | null }): FeedbackStatus {
  if (ticket.status === "feedback") return "open";
  if (ticket.status === "closed") return ticket.closeReason === "rejected" ? "rejected" : "archived";
  return "converted";
}

const FEEDBACK_LABEL: Record<FeedbackStatus, string> = { open: "Awaiting review", converted: "Converted to an issue", rejected: "Not proceeding", archived: "Archived" };
export function publicSubmissionStatus(idea: { status: FeedbackStatus; issue: { status: Status; substatus: Substatus | null } | null }): string {
  return idea.issue ? (idea.issue.substatus ? stateLabel(idea.issue.substatus) : statusLabel[idea.issue.status]) : FEEDBACK_LABEL[idea.status];
}
