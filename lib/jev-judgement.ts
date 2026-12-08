import type { JevRecord } from "@/lib/ticket-review";

/**
 * Jev's saved judgement in plain words (#1636), for the Requires confirmation step of the issue page's Status: what
 * Jev chose and how sure it was, and what Ziki made of it, or why the idea skipped Jev. Client-safe: no imports
 * beyond types.
 */

const CHOICE_WORDS: Record<string, string> = {
  auto_approve: "approve",
  human_review: "a person's review",
  escalated_review: "escalated review",
};

const OUTCOME_WORDS: Record<string, string> = {
  auto_approve: "made it an issue straight away",
  human_review: "held it for a person to review",
  escalated_review: "held it for escalated review",
};

const REASON_WORDS: Record<string, string> = {
  low_confidence: "because Jev's confidence was low",
  flagged_by_filer: "because whoever filed it asked for a person's approval",
  budget_exhausted: "because the AI allowance was used up, so Jev wasn't asked",
  not_configured: "because no AI allowance is set up, so Jev wasn't asked",
  no_api_key: "because Jev isn't set up, so it wasn't asked",
  security_finding: "because it is a security finding, whose details never leave Ziki, so Jev wasn't asked",
  internal_error: "because judging it failed",
  http_error: "because Jev's call failed",
  timeout: "because Jev took too long to answer",
  network_error: "because Jev couldn't be reached",
  invalid_response: "because Jev's answer couldn't be read",
  refusal: "because Jev declined to judge it",
  missing_answer: "because Jev gave no answer",
};

function percent(value: number | undefined | null): string | null {
  return typeof value === "number" && Number.isFinite(value) ? `${Math.round(value * 100)}%` : null;
}

export type JevJudgementView = {
  /** One line: "Jev: approve 73%, confidence 0.60, held for a person because confidence was low". */
  headline: string;
  /** Each choice and its probability, highest first. */
  probabilities: { choice: string; percent: string }[];
  model: string | null;
};

/**
 * What the Requires confirmation step says about Jev. `jev` is `Idea.jevResult` as stored (any shape: old rows are
 * read defensively); `vetted` when the idea was filed already vetted and so never went to Jev. Null when there is
 * nothing to say (an issue filed before Jev existed, or not from an idea).
 */
export function jevJudgement(jev: unknown, options: { vetted?: boolean } = {}): JevJudgementView | null {
  const record = jev && typeof jev === "object" ? (jev as Partial<JevRecord>) : null;
  if (!record) {
    return options.vetted
      ? { headline: "Jev didn't judge it: it was filed already vetted by a person.", probabilities: [], model: null }
      : null;
  }
  const outcome = OUTCOME_WORDS[record.outcome ?? ""] ?? "held it for a person to review";
  const reason = record.reason ? REASON_WORDS[record.reason] ?? `(${record.reason.replace(/_/g, " ")})` : null;
  const probabilities = Object.entries(record.probabilities ?? {})
    .filter((entry): entry is [string, number] => typeof entry[1] === "number")
    .sort((a, b) => b[1] - a[1])
    .map(([choice, value]) => ({ choice: CHOICE_WORDS[choice] ?? choice, percent: percent(value)! }));
  const model = typeof record.model === "string" && record.model ? record.model : null;

  if (record.called === false || !record.choice) {
    // No usable answer: say why it skipped Jev, or why Jev's call gave nothing.
    return { headline: `Jev didn't judge it: Ziki ${outcome} ${reason ?? "because Jev gave no answer"}.`, probabilities, model };
  }
  const choice = CHOICE_WORDS[record.choice] ?? record.choice;
  const chosen = percent(record.probabilities?.[record.choice]);
  const confidence = typeof record.confidence === "number" ? `confidence ${record.confidence.toFixed(2)}` : null;
  const said = [`${choice}${chosen ? ` ${chosen}` : ""}`, confidence].filter(Boolean).join(", ");
  return { headline: `Jev: ${said}. Ziki ${outcome}${reason ? ` ${reason}` : ""}.`, probabilities, model };
}
