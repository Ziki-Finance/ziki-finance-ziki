import "server-only";
import { askOpenRouter, type AiOutcome, type AiRequest } from "@/lib/ai";
import { REVIEW_CATEGORIES, REVIEW_CATEGORY_MEANING, isReviewCategory, type ReviewCategory } from "@/lib/review-category";

/**
 * #jev-review: Jev, Typesafe's decision model on OpenRouter, judges how much human review a newly filed idea needs.
 *
 * Jev is called through OpenRouter's Decisions API (`POST /api/alpha/decisions`), not chat completions: it answers a
 * typed question with a choice, its probabilities and a confidence, and gives no explanation text. We ask two `choice`
 * questions about the idea's state (its title, text, category and where it came from): `review_level`, how much
 * review it needs, and `review_category`, why a person should look at it (#1708). Jev alone decides what needs a person.
 *
 * This module only makes the call (through lib/ai.ts) and reads the answer. What the ticket then becomes (open, or held
 * for review) and the record are lib/ticket-review.ts. It fails closed: an HTTP error, a timeout, a refusal or a
 * malformed answer is a failure, and a failure never approves anything.
 */

export const JEV_DEFAULT_MODEL = "typesafe/jev-1.14";
/** The Decisions API (`/api/alpha/decisions`), as a path under lib/ai.ts's OpenRouter address (`/api`). */
export const JEV_PATH = "/alpha/decisions";
/** How long we wait for Jev before treating the call as failed. */
export const JEV_TIMEOUT_MS = 10_000;
/** The least confidence an `auto_approve` answer needs to make an idea live without anyone looking at it. */
export const JEV_AUTO_APPROVE_MIN_CONFIDENCE = 0.7;

export const REVIEW_LEVELS = ["auto_approve", "human_review", "escalated_review"] as const;
export type ReviewLevel = (typeof REVIEW_LEVELS)[number];

/** The model to call: `JEV_MODEL` when set, else Jev 1.14. */
export function jevModel(): string {
  return process.env.JEV_MODEL?.trim() || JEV_DEFAULT_MODEL;
}

export const REVIEW_LEVEL_QUESTION = {
  review_level: {
    type: "choice",
    instructions: "Decide how much human review this newly submitted ticket needs before agents may work on it.",
    criteria: {
      auto_approve: "Clear, safe, on-topic, non-duplicate-looking, low-risk ticket that agents can work on immediately.",
      human_review: "Unclear, possibly off-topic, low quality, or moderately risky; one more person should check it.",
      escalated_review:
        "Potentially harmful, abusive, spam, security-sensitive, legal/privacy-sensitive or high-impact; two people must check it.",
    },
  },
  // #1708: why a person should look at it. Read only when it is held; a missing answer leaves it uncategorised.
  review_category: {
    type: "choice",
    instructions: "If this ticket needs a person to check it before agents work on it, which reason fits best?",
    criteria: Object.fromEntries(REVIEW_CATEGORIES.map((category) => [category, REVIEW_CATEGORY_MEANING[category]])) as Record<ReviewCategory, string>,
  },
} as const;

/** What Jev reads about the idea. Built on the server from the saved idea, never from what a client sent. */
export type JevIdeaState = {
  title: string;
  summary: string | null;
  description: string;
  /** The idea's category (its type, such as "Fix" or "Feature"), when it has one. */
  category: string | null;
  /** `product` or `marketing` work. */
  track: string;
  workspace: string;
  project: string;
  /** Who filed it: a person in the web app, an agent through the API, or a signed-out visitor. */
  submittedBy: "human" | "agent" | "public";
};

export type JevUsage = { inputTokens: number; outputTokens: number; reportedCostUsd: number | null };

/** Why an answered call gave nothing usable. `network_error`: no response at all (unreachable, or no answer in time). */
export type JevFailureReason =
  | "http_error"
  | "network_error"
  | "invalid_response"
  | "refusal"
  | "missing_answer";

export type JevAnswer =
  | {
      ok: true;
      model: string;
      choice: ReviewLevel;
      probabilities: Partial<Record<ReviewLevel, number>>;
      /** Jev's confidence in its choice; its probability for the choice when it gives no confidence. */
      confidence: number | null;
      /** #1708: why a person should look at it; null when Jev gave no usable answer to that question. */
      category: ReviewCategory | null;
      usage: JevUsage | null;
    }
  | {
      ok: false;
      model: string;
      reason: JevFailureReason;
      /** The HTTP status for `http_error`. */
      status?: number;
      /** Present when the call answered (a refusal, a malformed answer): it is still charged. */
      usage: JevUsage | null;
    };

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** OpenRouter's `usage`, as tokens and the dollar cost it reports. Null when it sent none. */
export function readJevUsage(raw: unknown): JevUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = raw as Record<string, unknown>;
  const input = finiteNumber(usage.input_tokens) ?? finiteNumber(usage.prompt_tokens);
  const output = finiteNumber(usage.output_tokens) ?? finiteNumber(usage.completion_tokens);
  if (input === null && output === null) return null;
  return {
    inputTokens: Math.max(0, Math.trunc(input ?? 0)),
    outputTokens: Math.max(0, Math.trunc(output ?? 0)),
    reportedCostUsd: finiteNumber(usage.cost),
  };
}

function isReviewLevel(value: unknown): value is ReviewLevel {
  return typeof value === "string" && (REVIEW_LEVELS as readonly string[]).includes(value);
}

/** Reads the decisions response. Anything but a well-formed `review_level` choice is a failure. */
export function readJevResponse(body: unknown, model: string): JevAnswer {
  const root = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const usage = readJevUsage(root?.usage);
  const answers = root?.answers && typeof root.answers === "object" ? (root.answers as Record<string, unknown>) : null;
  if (!answers) return { ok: false, model, reason: "invalid_response", usage };
  const answer = answers.review_level;
  if (!answer || typeof answer !== "object") return { ok: false, model, reason: "missing_answer", usage };
  const { type, choice, probabilities, confidence } = answer as Record<string, unknown>;
  if (type === "refusal") return { ok: false, model, reason: "refusal", usage };
  if (type !== "choice" || !isReviewLevel(choice)) return { ok: false, model, reason: "invalid_response", usage };
  const probs: Partial<Record<ReviewLevel, number>> = {};
  if (probabilities && typeof probabilities === "object") {
    for (const level of REVIEW_LEVELS) {
      const value = finiteNumber((probabilities as Record<string, unknown>)[level]);
      if (value !== null) probs[level] = value;
    }
  }
  const categoryAnswer = answers.review_category && typeof answers.review_category === "object" ? (answers.review_category as Record<string, unknown>) : null;
  return {
    ok: true,
    category: categoryAnswer?.type === "choice" && isReviewCategory(categoryAnswer.choice) ? categoryAnswer.choice : null,
    // The dated model that answered (e.g. typesafe/jev-1.14-20261014), else the one asked for.
    model: typeof root?.model === "string" && root.model ? root.model : model,
    choice,
    probabilities: probs,
    confidence: finiteNumber(confidence) ?? probs[choice] ?? null,
    usage,
  };
}

/** Room for Jev's answer, in tokens: a decision is a few tokens, so this is a generous worst case. */
const JEV_MAX_OUTPUT_TOKENS = 1000;
/** Room for what the API adds to the request (the model's own framing), on top of the JSON we send. */
const JEV_PROMPT_OVERHEAD_TOKENS = 2000;

/** What asking Jev came to: an answer (usable or not) from a call that was made, or why no call was made. */
export type JevCall =
  | { status: "answered"; answer: JevAnswer; usageId: string; costMicroUsd: number }
  | { status: Exclude<AiOutcome<unknown>["status"], "ok" | "failed"> };

/**
 * Asks Jev how much review the idea needs, through lib/ai.ts (#ai): charged to `request.actor`, made once. A call that
 * failed (an error, a timeout, an answer it can't read) comes back answered with `ok: false`.
 */
export async function askJev(state: JevIdeaState, request: Omit<AiRequest, "model" | "worstCase">): Promise<JevCall> {
  const model = jevModel();
  let read = null as JevAnswer | null;
  const outcome = await askOpenRouter<JevAnswer>(
    {
      ...request,
      model,
      worstCase: { inputTokens: Buffer.byteLength(JSON.stringify(state), "utf8") + JEV_PROMPT_OVERHEAD_TOKENS, outputTokens: JEV_MAX_OUTPUT_TOKENS },
    },
    {
      path: JEV_PATH,
      body: { json: { model, state, questions: REVIEW_LEVEL_QUESTION } },
      timeoutMs: JEV_TIMEOUT_MS,
      read: (status, body) => {
        const answer: JevAnswer = status >= 200 && status < 300
          ? readJevResponse(body, model)
          : { ok: false, model, reason: "http_error", status, usage: readJevUsage(body && typeof body === "object" ? (body as Record<string, unknown>).usage : null) };
        read = answer;
        return {
          value: answer.ok ? answer : null,
          tokens: { inputTokens: answer.usage?.inputTokens ?? 0, outputTokens: answer.usage?.outputTokens ?? 0 },
          reportedCostUsd: answer.usage?.reportedCostUsd ?? null,
        };
      },
    },
  );
  if (outcome.status === "ok") return { status: "answered", answer: outcome.value, usageId: outcome.usageId, costMicroUsd: outcome.costMicroUsd };
  if (outcome.status === "failed") {
    return { status: "answered", answer: read ?? { ok: false, model, reason: "network_error", usage: null }, usageId: outcome.usageId, costMicroUsd: 0 };
  }
  return { status: outcome.status };
}

export type ReviewOutcome = {
  level: ReviewLevel;
  /** Why it is held when Jev's answer didn't decide it: a failure or low confidence. */
  reason: JevFailureReason | "low_confidence" | null;
};

/**
 * What Jev's answer means for the idea. Only a confident `auto_approve` makes it live; a failure of any kind is human
 * review (never approval); `escalated_review` stays escalated.
 */
export function reviewOutcome(answer: JevAnswer): ReviewOutcome {
  if (!answer.ok) return { level: "human_review", reason: answer.reason };
  if (answer.choice === "auto_approve") {
    if (answer.confidence === null || answer.confidence < JEV_AUTO_APPROVE_MIN_CONFIDENCE) return { level: "human_review", reason: "low_confidence" };
    return { level: "auto_approve", reason: null };
  }
  return { level: answer.choice, reason: null };
}
