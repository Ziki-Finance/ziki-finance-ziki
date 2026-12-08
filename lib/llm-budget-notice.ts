/**
 * #llm-budget: what a person is told when their idea was saved as typed because the organisation's daily LLM
 * allowance is used up. Client-safe: the idea page reads `?notice=` with it.
 */
export const LLM_BUDGET_NOTICE_PARAM = "llm_budget_exhausted";

export const LLM_BUDGET_NOTICE =
  "Your ticket was saved as you typed it: Ziki's LLM didn't write it up because this organisation is not subscribed to more LLM usage today (its daily allowance is used up). Upgrade to a paid plan for a higher allowance.";
