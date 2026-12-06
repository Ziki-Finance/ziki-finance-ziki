import "server-only";
import type { IdeaReviewDecision, IdeaReviewState, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { IssueApiError } from "@/lib/agent-api/errors";
import { assertOpenIdea, convertLocked, lockedIdea, ownsIdea, rejectLocked, type LockedIdea } from "@/lib/agent-api/idea-decisions";
import { securityTypeIds } from "@/lib/category-access";
import { isOrganisationAdmin } from "@/lib/organisation-role";
import { isSuperAdmin, type AppRole } from "@/lib/roles";
import {
  linkLlmUsageToIdea,
  releaseLlmReservation,
  reserveLlmBudget,
  settleLlmUsage,
  type LlmActor,
} from "@/lib/llm-budget";
import {
  askJev,
  jevModel,
  reviewOutcome,
  type JevAnswer,
  type JevIdeaState,
  type ReviewLevel,
  type ReviewOutcome,
} from "@/lib/jev";

/**
 * #jev-review: every new idea is judged by Jev (lib/jev.ts) right after it is saved, and either goes live as an issue
 * at once or is held for people to review. Idea verdicts (voting) are gone; this is how an idea becomes an issue.
 *
 * - `auto_approve` (and confident enough): the idea becomes an issue now, as an agent's convert used to make it.
 * - `human_review`: held until `reviewApprovalsNeeded` people approve it (the organisation's "human review" count,
 *   1 by default).
 * - `escalated_review`: held until the organisation's "escalated review" count approve it (2 by default).
 * - One reviewer's rejection rejects it.
 *
 * The count is copied onto the idea when it is filed, so a change in settings applies to ideas filed from then on.
 * Reviewers are people other than the idea's filer who may see its category (#category-access); owners and admins
 * always may. Each person counts once.
 *
 * Every Jev call is charged to the organisation's daily LLM allowance (#llm-budget), for the person or agent who filed
 * the idea. It fails closed: no key, no allowance left, an error, a timeout, a refusal or a low-confidence approval all
 * hold the idea for human review, and filing the idea never fails because of Jev. A security finding is never sent to
 * an outside service: it goes to escalated review without a call.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const IDEA_REVIEW_PURPOSE = "idea_review";
/** Room for Jev's answer, in tokens: a decision is a few tokens, so this is a generous worst case to reserve. */
const JEV_MAX_OUTPUT_TOKENS = 1000;
/** Room for what the API adds to the request (the model's own framing), on top of the JSON we send. */
const JEV_PROMPT_OVERHEAD_TOKENS = 2000;
/** The most of an idea's text Jev reads. */
const JEV_DESCRIPTION_MAX = 8000;

export const HELD_REVIEW_STATES = ["needs_review", "needs_escalated_review"] as const satisfies readonly IdeaReviewState[];

export function isHeldReviewState(state: IdeaReviewState | string | null | undefined): state is (typeof HELD_REVIEW_STATES)[number] {
  return state === "needs_review" || state === "needs_escalated_review";
}

/** The organisation's review counts: approvals for human review and for escalated review. */
export type ReviewSettings = { humanReview: number; escalatedReview: number };

export const DEFAULT_REVIEW_SETTINGS: Readonly<ReviewSettings> = Object.freeze({ humanReview: 1, escalatedReview: 2 });

export async function reviewSettingsFor(db: Db, organisationId: string): Promise<ReviewSettings> {
  const row = await db.organisation.findUnique({
    where: { id: organisationId },
    select: { reviewApprovalsNeeded: true, escalatedReviewApprovalsNeeded: true },
  });
  return {
    humanReview: Math.max(1, row?.reviewApprovalsNeeded ?? DEFAULT_REVIEW_SETTINGS.humanReview),
    escalatedReview: Math.max(1, row?.escalatedReviewApprovalsNeeded ?? DEFAULT_REVIEW_SETTINGS.escalatedReview),
  };
}

/** What Jev said, as the idea keeps it (`Idea.jevResult`) and the API and page show it. */
export type JevRecord = {
  model: string;
  /** What Ziki made of it. */
  outcome: ReviewLevel;
  /** Jev's own choice; null when it gave none (an error, a refusal, no call). */
  choice: ReviewLevel | null;
  probabilities: Partial<Record<ReviewLevel, number>>;
  confidence: number | null;
  /** Why it was held without Jev's approval deciding it, or null. */
  reason: ReviewOutcome["reason"] | "budget_exhausted" | "not_configured" | "security_finding" | "internal_error";
  inputTokens: number;
  outputTokens: number;
  /** Charged to the allowance at the stored price, in micro-dollars. */
  costMicroUsd: number;
  /** What OpenRouter said the call cost, in dollars. */
  reportedCostUsd: number | null;
  /** False when no call was made. */
  called: boolean;
};

export type IdeaReviewResult = {
  state: IdeaReviewState;
  approvalsNeeded: number | null;
  /** The issue it became, when it went live. */
  issue: { id: string; number: number } | null;
  jev: JevRecord | null;
};

/** Making an issue publishes events and webhooks inside the transaction: more room than the 5 s default. */
const REVIEW_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };

function stateFor(level: ReviewLevel): IdeaReviewState {
  return level === "auto_approve" ? "live" : level === "escalated_review" ? "needs_escalated_review" : "needs_review";
}

export function approvalsNeededFor(state: IdeaReviewState, settings: ReviewSettings): number | null {
  if (state === "needs_review") return settings.humanReview;
  if (state === "needs_escalated_review") return settings.escalatedReview;
  return null;
}

type IdeaForReview = {
  id: string;
  status: string;
  reviewState: IdeaReviewState | null;
  reviewApprovalsNeeded: number | null;
  organisationId: string;
  title: string;
  summary: string | null;
  description: string;
  track: string;
  source: string;
  createdByAgentId: string | null;
  humanApprovalKind: string | null;
  issueId: string | null;
  jevResult: Prisma.JsonValue;
  type: { name: string; security: boolean } | null;
  securityFinding: { ideaId: string | null } | null;
  organisation: { name: string };
  project: { name: string };
};

async function loadIdeaForReview(ideaId: string): Promise<IdeaForReview | null> {
  return prisma.idea.findFirst({
    where: { id: ideaId, isDeleted: false },
    select: {
      id: true, status: true, reviewState: true, reviewApprovalsNeeded: true, organisationId: true,
      title: true, summary: true, description: true, track: true, source: true, createdByAgentId: true,
      humanApprovalKind: true, issueId: true, jevResult: true,
      type: { select: { name: true, security: true } },
      securityFinding: { select: { ideaId: true } },
      organisation: { select: { name: true } },
      project: { select: { name: true } },
    },
  });
}

/** What Jev reads: the saved idea, never what the client sent. */
export function jevStateFor(idea: Pick<IdeaForReview, "title" | "summary" | "description" | "track" | "source" | "createdByAgentId" | "type" | "organisation" | "project">): JevIdeaState {
  return {
    title: idea.title,
    summary: idea.summary,
    description: idea.description.length > JEV_DESCRIPTION_MAX ? `${idea.description.slice(0, JEV_DESCRIPTION_MAX)}…` : idea.description,
    category: idea.type?.name ?? null,
    track: idea.track,
    workspace: idea.organisation.name,
    project: idea.project.name,
    submittedBy: idea.source === "public" ? "public" : idea.createdByAgentId ? "agent" : "human",
  };
}

function record(answer: JevAnswer | null, outcome: ReviewOutcome, costMicroUsd: number, reason?: JevRecord["reason"]): JevRecord {
  return {
    model: answer?.model ?? jevModel(),
    outcome: outcome.level,
    choice: answer?.ok ? answer.choice : null,
    probabilities: answer?.ok ? answer.probabilities : {},
    confidence: answer?.ok ? answer.confidence : null,
    reason: reason ?? outcome.reason,
    inputTokens: answer?.usage?.inputTokens ?? 0,
    outputTokens: answer?.usage?.outputTokens ?? 0,
    costMicroUsd,
    reportedCostUsd: answer?.usage?.reportedCostUsd ?? null,
    called: answer !== null,
  };
}

function heldWithoutCall(reason: JevRecord["reason"], level: ReviewLevel = "human_review"): JevRecord {
  return {
    model: jevModel(), outcome: level, choice: null, probabilities: {}, confidence: null, reason,
    inputTokens: 0, outputTokens: 0, costMicroUsd: 0, reportedCostUsd: null, called: false,
  };
}

export type ReviewDependencies = { ask?: typeof askJev; minConfidence?: number };

/**
 * Judges a newly saved idea and records where it lands: live (an issue now) or held for review. Call it right after
 * the idea's transaction commits, on every path that files one. Never throws: a failure of any kind holds the idea
 * for human review. An idea already judged (a replayed request), or no longer open, is left as it is.
 */
export async function reviewNewIdea(ideaId: string, actor: LlmActor, deps: ReviewDependencies = {}): Promise<IdeaReviewResult | null> {
  let idea: IdeaForReview | null = null;
  try {
    idea = await loadIdeaForReview(ideaId);
    if (!idea) return null;
    if (idea.status !== "open" || idea.reviewState !== null) return currentResult(idea);

    // A security finding's details never leave Ziki: it is held for escalated review without a call.
    if (idea.securityFinding || idea.type?.security) {
      return await applyReview(idea.id, heldWithoutCall("security_finding", "escalated_review"), null);
    }
    const flaggedByFiler = Boolean(idea.humanApprovalKind);
    if (!process.env.OPEN_ROUTER_KEY?.trim()) return await applyReview(idea.id, heldWithoutCall("no_api_key"), null);

    const state = jevStateFor(idea);
    const model = jevModel();
    const reserved = await reserveLlmBudget({
      actor,
      purpose: IDEA_REVIEW_PURPOSE,
      model,
      worstCase: {
        inputTokens: Buffer.byteLength(JSON.stringify(state), "utf8") + JEV_PROMPT_OVERHEAD_TOKENS,
        outputTokens: JEV_MAX_OUTPUT_TOKENS,
      },
    });
    if (!reserved.ok) {
      if (reserved.reason === "not_configured") {
        logger.error(`[idea-review] No LLM allowance or no price for ${model} is set (super admin, LLM budget); holding the idea for review.`);
      }
      return await applyReview(idea.id, heldWithoutCall(reserved.reason === "exhausted" ? "budget_exhausted" : "not_configured"), null);
    }
    const usageId = reserved.reservation.id;
    let answer: JevAnswer;
    try {
      answer = await (deps.ask ?? askJev)(state, { model });
    } catch (error) {
      logger.error("[idea-review] Jev call threw", error);
      answer = { ok: false, model, reason: "network_error", usage: null };
    }
    let costMicroUsd = 0;
    if (answer.usage) {
      costMicroUsd = await settleLlmUsage(usageId, answer.usage, new Date(), answer.usage.reportedCostUsd);
    } else {
      // No answer, so no usage: the reservation is given back.
      await releaseLlmReservation(usageId);
    }
    if (!answer.ok) logger.warn(`[idea-review] Jev gave no usable answer (${answer.reason}${answer.ok === false && answer.status ? ` ${answer.status}` : ""}); holding the idea for review.`);
    const outcome = reviewOutcome(answer, { minConfidence: deps.minConfidence, flaggedByFiler });
    return await applyReview(idea.id, record(answer, outcome, costMicroUsd), usageId);
  } catch (error) {
    logger.error("[idea-review] reviewing a new idea failed; holding it for review", error);
    if (!idea) return null;
    try {
      return await applyReview(idea.id, heldWithoutCall("internal_error"), null);
    } catch (fallbackError) {
      logger.error("[idea-review] holding the idea for review failed too", fallbackError);
      return null;
    }
  }
}

function currentResult(idea: Pick<IdeaForReview, "reviewState" | "reviewApprovalsNeeded" | "jevResult" | "issueId">): IdeaReviewResult | null {
  if (!idea.reviewState) return null;
  return { state: idea.reviewState, approvalsNeeded: idea.reviewApprovalsNeeded, issue: null, jev: (idea.jevResult as JevRecord | null) ?? null };
}

/** Records Jev's answer on the idea and does what it says, under the idea's row lock. */
async function applyReview(ideaId: string, jev: JevRecord, usageId: string | null): Promise<IdeaReviewResult | null> {
  return prisma.$transaction(async (tx) => {
    const meta = await tx.idea.findUnique({ where: { id: ideaId }, select: { organisationId: true, projectId: true, reporterId: true } });
    if (!meta) return null;
    const scope = { organisationId: meta.organisationId, projectId: meta.projectId };
    const locked = await lockedIdea(tx, scope, ideaId);
    if (usageId) await linkLlmUsageToIdea(tx, usageId, ideaId);
    // Someone else decided it meanwhile (an owner, a replay): leave it.
    if (locked.status !== "open" || locked.reviewState !== null) return null;
    const state = stateFor(jev.outcome);
    const approvalsNeeded = approvalsNeededFor(state, await reviewSettingsFor(tx, meta.organisationId));
    await tx.idea.update({
      where: { id: ideaId },
      data: {
        reviewState: state === "live" ? "live" : state,
        reviewApprovalsNeeded: approvalsNeeded,
        jevResult: jev as unknown as Prisma.InputJsonValue,
        jevEvaluatedAt: new Date(),
      },
    });
    if (state !== "live") return { state, approvalsNeeded, issue: null, jev };
    const converted = await convertLocked(
      tx,
      scope,
      { ...locked, reviewState: "live" },
      { userId: meta.reporterId, agentId: null },
      { via: "jev_auto_approve", model: jev.model, confidence: jev.confidence },
    );
    return { state, approvalsNeeded, issue: { id: converted.issueId, number: converted.issueNumber }, jev };
  }, REVIEW_TRANSACTION);
}

// ---------------------------------------------------------------------------
// Reviewing a held idea
// ---------------------------------------------------------------------------

export type Reviewer = { id: string; role?: AppRole | string | null };

export type ReviewEligibility =
  | { allowed: true }
  | { allowed: false; status: 403 | 409; error: string; message: string };

/**
 * Whether `user` may review this held idea: not its filer, and a member who may see its category (owners and admins
 * always may; a project member who isn't in the organisation sees everything but security work).
 */
export async function reviewEligibility(
  db: Db,
  user: Reviewer,
  idea: Pick<LockedIdea, "organisationId" | "projectId" | "reporterId" | "beneficiaryUserId" | "createdByOwnerId" | "status" | "reviewState"> & { typeId: string | null },
): Promise<ReviewEligibility> {
  if (idea.status !== "open" || !isHeldReviewState(idea.reviewState)) {
    return { allowed: false, status: 409, error: "not_in_review", message: "This idea isn't waiting for review." };
  }
  if (ownsIdea(idea, user.id)) {
    return { allowed: false, status: 403, error: "own_idea", message: "You filed this idea, so someone else has to review it." };
  }
  if (isSuperAdmin(user.role as AppRole)) return { allowed: true };
  const membership = await db.membership.findUnique({
    where: { organisationId_userId: { organisationId: idea.organisationId, userId: user.id } },
    select: { role: true, hiddenTypeIds: true },
  });
  if (membership) {
    if (isOrganisationAdmin(membership.role)) return { allowed: true };
    if (idea.typeId && membership.hiddenTypeIds.includes(idea.typeId)) return notAllowedCategory();
    return { allowed: true };
  }
  const projectMember = await db.projectMembership.findUnique({
    where: { projectId_userId: { projectId: idea.projectId, userId: user.id } },
    select: { id: true },
  });
  if (!projectMember) {
    return { allowed: false, status: 403, error: "not_a_member", message: "Only members of this project can review its ideas." };
  }
  if (idea.typeId && (await securityTypeIds(idea.organisationId, db)).includes(idea.typeId)) return notAllowedCategory();
  return { allowed: true };
}

function notAllowedCategory(): ReviewEligibility {
  return { allowed: false, status: 403, error: "category_not_allowed", message: "You can't review ideas in this category." };
}

export type IdeaReviewSummary = {
  state: IdeaReviewState | null;
  needed: number | null;
  approvals: number;
  rejections: number;
  reviews: { reviewerId: string; name: string | null; image: string | null; decision: IdeaReviewDecision; note: string | null; createdAt: Date }[];
  jev: JevRecord | null;
};

export async function ideaReviewSummary(db: Db, ideaId: string): Promise<IdeaReviewSummary> {
  const idea = await db.idea.findUnique({
    where: { id: ideaId },
    select: {
      reviewState: true, reviewApprovalsNeeded: true, jevResult: true,
      reviews: { orderBy: { createdAt: "asc" }, select: { reviewerId: true, decision: true, note: true, createdAt: true, reviewer: { select: { name: true, image: true } } } },
    },
  });
  const reviews = (idea?.reviews ?? []).map((row) => ({
    reviewerId: row.reviewerId, name: row.reviewer.name, image: row.reviewer.image, decision: row.decision, note: row.note, createdAt: row.createdAt,
  }));
  return {
    state: idea?.reviewState ?? null,
    needed: idea?.reviewApprovalsNeeded ?? null,
    approvals: reviews.filter((row) => row.decision === "approve").length,
    rejections: reviews.filter((row) => row.decision === "reject").length,
    reviews,
    jev: (idea?.jevResult as JevRecord | null) ?? null,
  };
}

export type RecordedReview = {
  state: IdeaReviewState;
  approvals: number;
  needed: number;
  /** True when this person had already given the same decision: it counts once. */
  alreadyReviewed: boolean;
  issue: { id: string; number: number } | null;
};

/**
 * A person approves or rejects an idea held for review. Enough approvals make it an issue; one rejection rejects it.
 * The same decision again changes nothing (each person counts once); a different one is refused.
 */
export async function recordIdeaReview(input: {
  user: Reviewer;
  ideaId: string;
  decision: IdeaReviewDecision;
  note?: string | null;
}): Promise<RecordedReview> {
  const note = input.note?.trim().slice(0, 2000) || null;
  return prisma.$transaction(async (tx) => {
    const meta = await tx.idea.findFirst({
      where: { id: input.ideaId, isDeleted: false },
      select: { organisationId: true, projectId: true, typeId: true },
    });
    if (!meta) throw new IssueApiError(404, "Idea not found.");
    const scope = { organisationId: meta.organisationId, projectId: meta.projectId };
    const locked = await lockedIdea(tx, scope, input.ideaId);
    if (locked.status !== "open") assertOpenIdea(locked);
    const eligibility = await reviewEligibility(tx, input.user, { ...locked, typeId: meta.typeId });
    if (!eligibility.allowed) {
      throw new IssueApiError(eligibility.status, eligibility.message, { error: eligibility.error, message: eligibility.message });
    }
    const needed = locked.reviewApprovalsNeeded ?? 1;
    const existing = await tx.ideaReview.findUnique({
      where: { ideaId_reviewerId: { ideaId: locked.id, reviewerId: input.user.id } },
      select: { decision: true },
    });
    if (existing && existing.decision !== input.decision) {
      const message = "You already reviewed this idea.";
      throw new IssueApiError(409, message, { error: "already_reviewed", message, decision: existing.decision });
    }
    if (!existing) {
      await tx.ideaReview.create({ data: { ideaId: locked.id, reviewerId: input.user.id, decision: input.decision, note } });
    }
    const approvers = await tx.ideaReview.findMany({ where: { ideaId: locked.id, decision: "approve" }, select: { reviewerId: true } });
    const approvals = approvers.length;
    const alreadyReviewed = Boolean(existing);

    if (input.decision === "reject") {
      await rejectLocked(tx, scope, locked, { userId: input.user.id, agentId: null }, note ?? "Rejected in review.", {
        via: "review",
        rejectedByUserId: input.user.id,
      });
      return { state: "rejected" as const, approvals, needed, alreadyReviewed, issue: null };
    }
    if (approvals >= needed) {
      const converted = await convertLocked(tx, scope, locked, { userId: input.user.id, agentId: null }, {
        via: "review",
        approvedByUserIds: approvers.map((row) => row.reviewerId),
        needed,
      });
      return { state: "live" as const, approvals, needed, alreadyReviewed, issue: { id: converted.issueId, number: converted.issueNumber } };
    }
    return { state: locked.reviewState as IdeaReviewState, approvals, needed, alreadyReviewed, issue: null };
  }, REVIEW_TRANSACTION);
}
