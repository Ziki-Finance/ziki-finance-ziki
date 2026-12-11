/**
 * #jev-review: how a Feedback ticket's review is labelled, client-safe (lists, the ticket page, the public tracking
 * page). The value is the ticket's substatus (`feedback`, `needs_review`, `needs_escalated_review`), or anything else
 * once it left Feedback, which has no badge.
 */

export type ReviewStateValue = string;

/** "Needs review (0 of 1)" or "Needs escalated review (1 of 2)"; null when it isn't held. */
export function reviewBadgeLabel(state: ReviewStateValue | null | undefined, verifications: number, needed: number | null | undefined): string | null {
  if (state === "needs_review") return `Needs review (${verifications} of ${needed ?? 1})`;
  if (state === "needs_escalated_review") return `Needs escalated review (${verifications} of ${needed ?? 2})`;
  if (state === "feedback") return "Not reviewed yet";
  return null;
}

const REASONS: Record<string, string> = {
  low_confidence: "Jev wasn't sure enough to verify it",
  no_api_key: "Jev isn't set up on this server",
  budget_exhausted: "the organisation's daily LLM allowance is used up",
  not_configured: "no LLM allowance or no price for Jev is set",
  security_finding: "security findings are never sent to an outside service",
  refusal: "Jev declined to judge it",
  http_error: "Jev returned an error",
  timeout: "Jev didn't answer in time",
  network_error: "Jev couldn't be reached",
  invalid_response: "Jev's answer couldn't be read",
  missing_answer: "Jev gave no answer",
  internal_error: "something went wrong judging it",
};

const CHOICES: Record<string, string> = {
  auto_verify: "verify it now",
  human_review: "people should check it",
  escalated_review: "it needs an escalated review",
};

/** One line on why the ticket is where it is: Jev's choice and confidence, or why Jev didn't decide it. */
export function jevLine(jev: { choice?: string | null; confidence?: number | null; reason?: string | null } | null | undefined): string | null {
  if (!jev) return null;
  if (jev.reason && REASONS[jev.reason] && jev.reason !== "low_confidence") {
    return `Held for review: ${REASONS[jev.reason]}.`;
  }
  const choice = jev.choice ? CHOICES[jev.choice] ?? jev.choice : null;
  const confidence = typeof jev.confidence === "number" ? ` (${Math.round(jev.confidence * 100)}% sure)` : "";
  const why = jev.reason && REASONS[jev.reason] ? `; held because ${REASONS[jev.reason]}` : "";
  return choice ? `Jev: ${choice}${confidence}${why}.` : null;
}
