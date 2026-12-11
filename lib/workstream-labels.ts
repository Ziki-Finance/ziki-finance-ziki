import type { WorkKind } from "@/lib/agent-api/work";

/** How each kind of work reads as a section heading. */
export const KIND_LABEL: Partial<Record<WorkKind, string>> = {
  active_claim: "Work in hand",
  claim_window: "Claims waiting for their window",
  claim_issue: "Issues to claim",
  investigate_issue: "Issues to investigate",
  review_comment: "Comments to upvote",
  test_fix: "Delivered work to judge",
  accept_fix: "Delivered work to Confirm",
  report_pr_status: "Pull requests to check",
  report_deployment: "Deployments to report",
  close_issue: "Issues to close",
  review_idle: "Idle work to review",
  sense_check: "Work that may be abandoned",
  deliver_stranded: "Pull requests to deliver",
  repair_pull_request: "Pull request links to repair",
  vote_priority: "Issues to vote a priority on",
  research_job: "Research jobs",
};

/** Which agents can do a kind of work. */
export const ROLE_LABEL: Record<string, string> = { working: "Any agent", manager: "Manager agents", merger: "Merger agents" };
