import "server-only";
import type { Prisma, PrismaClient, ReviewDecision, Substatus, WorkTrack } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { parseIssueRef } from "@/lib/issue-ref";
import { assigneeChangedSummary, createdSummary, statusChangedSummary } from "@/lib/activity-log";
import { FEEDBACK_SUBSTATUSES, REVIEW_SUBSTATUSES, moveTo } from "@/lib/issue-substatus";
import { designSelection } from "@/lib/plan-design";
import { designFields } from "@/lib/design-review";
import type { ReviewCategory } from "@/lib/review-category";
import { securityTypeIds } from "@/lib/category-access";
import { isOrganisationAdmin } from "@/lib/organisation-role";
import { isSuperAdmin, type AppRole } from "@/lib/roles";
import {
  linkLlmUsageToTicket,
  releaseLlmReservation,
  reserveLlmBudget,
  settleLlmUsage,
  type LlmActor,
} from "@/lib/llm-budget";
import {
  askJev,
  jevModel,
  openRouterKey,
  reviewOutcome,
  type JevAnswer,
  type JevIdeaState,
  type ReviewLevel,
  type ReviewOutcome,
} from "@/lib/jev";

/**
 * How a ticket is approved (#one-ticket, #jev-review). Every ticket is a `Bug`. A new one that wasn't filed already
 * vetted starts in Feedback: `feedback` when it came from outside (the public form), `needs_review` otherwise. Right
 * after it is saved Jev (lib/jev.ts) judges it, once (`jevEvaluatedAt`):
 *
 * - `auto_approve` (and confident enough): approved now, Feedback → Open on the same row. Anyone's agent may claim it.
 * - `human_review`: Feedback · Needs review until `reviewApprovalsNeeded` people approve it (the organisation's
 *   "human review" count, 1 by default).
 * - `escalated_review`: Feedback · Needs escalated review, the organisation's "escalated review" count (2 by default).
 * - One reviewer's rejection closes it with reason `rejected`.
 *
 * There is no confirmation step after that: Open means claimable. The agent that takes it may close it at once with a
 * reason if it finds it isn't needed (lib/agent-api/close-suggestions.ts).
 *
 * The count is copied onto the ticket when Jev holds it, so a change in settings applies from then on. Reviewers are
 * people who may see its category (#category-access), its filer included (#1643); owners and admins always may. Each
 * person counts once. Agents never review: this is a person's step in the web app.
 *
 * Every Jev call is charged to the organisation's daily LLM allowance (#llm-budget), for whoever filed the ticket. It
 * fails closed: no key, no allowance left, an error, a timeout, a refusal or a low-confidence approval all hold the
 * ticket for human review, and filing never fails because of Jev. A security finding is never sent to an outside
 * service: it goes to escalated review without a call.
 */

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;
type Scope = { organisationId: string; projectId: string };

/** The LLM allowance's purpose for a Jev call. The stored value predates tickets being one, so it stays. */
export const TICKET_REVIEW_PURPOSE = "idea_review";
/** Room for Jev's answer, in tokens: a decision is a few tokens, so this is a generous worst case to reserve. */
const JEV_MAX_OUTPUT_TOKENS = 1000;
/** Room for what the API adds to the request (the model's own framing), on top of the JSON we send. */
const JEV_PROMPT_OVERHEAD_TOKENS = 2000;
/** The most of a ticket's text Jev reads. */
const JEV_DESCRIPTION_MAX = 8000;

/** Approving publishes events and webhooks inside the transaction: more room than the 5 s default. */
const REVIEW_TRANSACTION = { maxWait: 10_000, timeout: 15_000 };

export function isHeldForReview(substatus: Substatus | string | null | undefined): substatus is (typeof REVIEW_SUBSTATUSES)[number] {
  return substatus === "needs_review" || substatus === "needs_escalated_review";
}

function isFeedbackSubstatus(substatus: string): boolean {
  return (FEEDBACK_SUBSTATUSES as readonly string[]).includes(substatus);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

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

export function approvalsNeededFor(substatus: Substatus | string, settings: ReviewSettings): number | null {
  if (substatus === "needs_review") return settings.humanReview;
  if (substatus === "needs_escalated_review") return settings.escalatedReview;
  return null;
}

// ---------------------------------------------------------------------------
// Jev's answer
// ---------------------------------------------------------------------------

/** What Jev said, as the ticket keeps it (`Bug.jevResult`) and the API and page show it. */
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
  /** #1708: why a person should look at it, when it is held; null when it isn't, or Jev gave no reason. */
  category: ReviewCategory | null;
};

export type TicketReviewResult = {
  /** Where it landed: `open` (approved) or the Feedback step it is held at. */
  substatus: Substatus;
  approvalsNeeded: number | null;
  /** True when Jev approved it. */
  approved: boolean;
  jev: JevRecord | null;
};

/** Where Jev's level puts a ticket. */
function substatusFor(level: ReviewLevel): Substatus {
  return level === "auto_approve" ? "open" : level === "escalated_review" ? "needs_escalated_review" : "needs_review";
}

type TicketForJev = {
  id: string;
  number: number;
  organisationId: string;
  projectId: string;
  substatus: Substatus;
  jevEvaluatedAt: Date | null;
  reviewApprovalsNeeded: number | null;
  jevResult: Prisma.JsonValue;
  title: string;
  summary: string | null;
  description: string;
  track: WorkTrack;
  source: string;
  createdByAgentId: string | null;
  type: { name: string; security: boolean } | null;
  securityFinding: { id: string } | null;
  organisation: { name: string };
  project: { name: string };
};

async function loadTicketForJev(bugId: string): Promise<TicketForJev | null> {
  return prisma.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: {
      id: true, number: true, organisationId: true, projectId: true, substatus: true, jevEvaluatedAt: true,
      reviewApprovalsNeeded: true, jevResult: true, title: true, summary: true, description: true, track: true,
      source: true, createdByAgentId: true,
      type: { select: { name: true, security: true } },
      securityFinding: { select: { id: true } },
      organisation: { select: { name: true } },
      project: { select: { name: true } },
    },
  });
}

/** What Jev reads: the saved ticket, never what the client sent. */
export function jevStateFor(ticket: Pick<TicketForJev, "title" | "summary" | "description" | "track" | "source" | "createdByAgentId" | "type" | "organisation" | "project">): JevIdeaState {
  return {
    title: ticket.title,
    summary: ticket.summary,
    description: ticket.description.length > JEV_DESCRIPTION_MAX ? `${ticket.description.slice(0, JEV_DESCRIPTION_MAX)}…` : ticket.description,
    category: ticket.type?.name ?? null,
    track: ticket.track,
    workspace: ticket.organisation.name,
    project: ticket.project.name,
    submittedBy: ticket.source === "public" ? "public" : ticket.createdByAgentId ? "agent" : "human",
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
    // Only a held ticket carries a reason a person should look at it.
    category: outcome.level !== "auto_approve" && answer?.ok ? answer.category : null,
  };
}

function heldWithoutCall(reason: JevRecord["reason"], level: ReviewLevel = "human_review"): JevRecord {
  return {
    model: jevModel(), outcome: level, choice: null, probabilities: {}, confidence: null, reason,
    inputTokens: 0, outputTokens: 0, costMicroUsd: 0, reportedCostUsd: null, called: false,
    category: reason === "security_finding" ? "security" : null,
  };
}

export type ReviewDependencies = { ask?: typeof askJev; minConfidence?: number };

/**
 * Judges a newly saved Feedback ticket and records where it lands: Open (approved) or held for review. Call it right
 * after the ticket's transaction commits, on every path that files one. Never throws: a failure of any kind holds the
 * ticket for human review. A ticket already judged (a replayed request), or no longer in Feedback, is left as it is.
 */
export async function reviewNewTicket(bugId: string, actor: LlmActor, deps: ReviewDependencies = {}): Promise<TicketReviewResult | null> {
  let ticket: TicketForJev | null = null;
  try {
    ticket = await loadTicketForJev(bugId);
    if (!ticket) return null;
    if (!isFeedbackSubstatus(ticket.substatus) || ticket.jevEvaluatedAt !== null) return currentResult(ticket);

    // A security finding's details never leave Ziki: it is held for escalated review without a call.
    if (ticket.securityFinding || ticket.type?.security) {
      return await applyReview(ticket.id, heldWithoutCall("security_finding", "escalated_review"), null);
    }
    if (!openRouterKey()) return await applyReview(ticket.id, heldWithoutCall("no_api_key"), null);

    const state = jevStateFor(ticket);
    const model = jevModel();
    const reserved = await reserveLlmBudget({
      actor,
      purpose: TICKET_REVIEW_PURPOSE,
      model,
      worstCase: {
        inputTokens: Buffer.byteLength(JSON.stringify(state), "utf8") + JEV_PROMPT_OVERHEAD_TOKENS,
        outputTokens: JEV_MAX_OUTPUT_TOKENS,
      },
    });
    if (!reserved.ok) {
      if (reserved.reason === "not_configured") {
        logger.error(`[ticket-review] No LLM allowance or no price for ${model} is set (super admin, LLM budget); holding the ticket for review.`);
      }
      return await applyReview(ticket.id, heldWithoutCall(reserved.reason === "exhausted" ? "budget_exhausted" : "not_configured"), null);
    }
    const usageId = reserved.reservation.id;
    let answer: JevAnswer;
    try {
      answer = await (deps.ask ?? askJev)(state, { model });
    } catch (error) {
      logger.error("[ticket-review] Jev call threw", error);
      answer = { ok: false, model, reason: "network_error", usage: null };
    }
    let costMicroUsd = 0;
    if (answer.usage) {
      costMicroUsd = await settleLlmUsage(usageId, answer.usage, new Date(), answer.usage.reportedCostUsd);
    } else {
      // No answer, so no usage: the reservation is given back.
      await releaseLlmReservation(usageId);
    }
    if (!answer.ok) logger.warn(`[ticket-review] Jev gave no usable answer (${answer.reason}${answer.ok === false && answer.status ? ` ${answer.status}` : ""}); holding the ticket for review.`);
    const outcome = reviewOutcome(answer, { minConfidence: deps.minConfidence });
    return await applyReview(ticket.id, record(answer, outcome, costMicroUsd), usageId);
  } catch (error) {
    logger.error("[ticket-review] reviewing a new ticket failed; holding it for review", error);
    if (!ticket) return null;
    try {
      return await applyReview(ticket.id, heldWithoutCall("internal_error"), null);
    } catch (fallbackError) {
      logger.error("[ticket-review] holding the ticket for review failed too", fallbackError);
      return null;
    }
  }
}

function currentResult(ticket: Pick<TicketForJev, "substatus" | "reviewApprovalsNeeded" | "jevResult" | "jevEvaluatedAt">): TicketReviewResult | null {
  if (!ticket.jevEvaluatedAt) return null;
  return {
    substatus: ticket.substatus,
    approvalsNeeded: ticket.reviewApprovalsNeeded,
    approved: !isFeedbackSubstatus(ticket.substatus),
    jev: (ticket.jevResult as JevRecord | null) ?? null,
  };
}

/** Records Jev's answer on the ticket and does what it says, under the ticket's row lock. */
async function applyReview(bugId: string, jev: JevRecord, usageId: string | null): Promise<TicketReviewResult | null> {
  return prisma.$transaction(async (tx) => {
    const meta = await tx.bug.findUnique({ where: { id: bugId }, select: { organisationId: true, projectId: true, reporterId: true } });
    if (!meta) return null;
    const scope = { organisationId: meta.organisationId, projectId: meta.projectId };
    const locked = await lockedTicket(tx, scope, bugId);
    if (usageId) await linkLlmUsageToTicket(tx, usageId, bugId);
    // Someone else decided it meanwhile (an owner, a replay): leave it.
    if (!isFeedbackSubstatus(locked.substatus) || locked.jevEvaluatedAt !== null) return null;
    const to = substatusFor(jev.outcome);
    const approvalsNeeded = approvalsNeededFor(to, await reviewSettingsFor(tx, meta.organisationId));
    await tx.bug.update({
      where: { id: bugId },
      data: {
        reviewApprovalsNeeded: approvalsNeeded,
        jevResult: jev as unknown as Prisma.InputJsonValue,
        jevEvaluatedAt: new Date(),
      },
    });
    if (to === "open") {
      await approveLocked(tx, scope, locked, { userId: meta.reporterId, agentId: null }, { via: "jev_auto_approve", model: jev.model, confidence: jev.confidence });
      return { substatus: "open" as Substatus, approvalsNeeded, approved: true, jev };
    }
    if (to !== locked.substatus) {
      await tx.bug.update({ where: { id: bugId }, data: moveTo(to) });
      await tx.bugActivity.create({
        data: {
          bugId, actorId: meta.reporterId, type: "status_changed", summary: statusChangedSummary(locked.substatus, to),
          metadata: { field: "status", from: locked.substatus, to, via: "jev", reason: jev.reason },
        },
      });
    }
    return { substatus: to, approvalsNeeded, approved: false, jev };
  }, REVIEW_TRANSACTION);
}

// ---------------------------------------------------------------------------
// Locking, approving and rejecting
// ---------------------------------------------------------------------------

export type LockedTicket = {
  designChange?: boolean;
  id: string;
  number: number;
  organisationId: string;
  projectId: string;
  status: string;
  substatus: Substatus;
  track: WorkTrack;
  source: string;
  typeId: string | null;
  reporterId: string;
  beneficiaryUserId: string;
  createdByOwnerId: string | null;
  reviewApprovalsNeeded: number | null;
  jevEvaluatedAt: Date | null;
};

const TICKET_NOT_FOUND = "Ticket not found in this project.";

/** `ref` is the ticket's number (or an old number aliased to it) or id. Locks the row for the rest of the transaction. */
export async function lockedTicket(tx: Tx, scope: Scope, ref: string): Promise<LockedTicket> {
  const parsed = parseIssueRef(ref);
  const byNumber = parsed.kind === "number" ? parsed.number : null;
  const byId = parsed.kind === "id" ? parsed.id : null;
  const rows = await tx.$queryRaw<LockedTicket[]>`
    SELECT b."id", b."number", b."organisationId", b."projectId", b."status"::text AS "status", b."substatus"::text AS "substatus",
           b."track"::text AS "track", b."source", b."typeId", b."reporterId", b."beneficiaryUserId",
           (b."jevResult"->>'category' = 'design_change') IS TRUE AS "designChange",
           a."ownerUserId" AS "createdByOwnerId", b."reviewApprovalsNeeded", b."jevEvaluatedAt"
    FROM "Bug" b
    LEFT JOIN "Agent" a ON a."id" = b."createdByAgentId"
    WHERE b."organisationId" = ${scope.organisationId}
      AND b."projectId" = ${scope.projectId}
      AND b."isDeleted" = false
      AND (
        b."id" = ${byId}
        OR b."number" = ${byNumber}
        OR b."id" = (SELECT n."bugId" FROM "IssueNumberAlias" n WHERE n."organisationId" = ${scope.organisationId} AND n."number" = ${byNumber})
      )
    ORDER BY (b."number" = ${byNumber}) DESC NULLS LAST
    LIMIT 1
    FOR NO KEY UPDATE OF b
  `;
  if (!rows.length) throw new IssueApiError(404, TICKET_NOT_FOUND);
  return rows[0];
}

/** The ticket's owner: its reporter, the person it is for, or the owner of the agent that filed it. */
export function ownsTicket(ticket: Pick<LockedTicket, "reporterId" | "beneficiaryUserId" | "createdByOwnerId">, userId: string): boolean {
  return ticket.reporterId === userId || ticket.beneficiaryUserId === userId || ticket.createdByOwnerId === userId;
}

/** Throws 409 unless the ticket is still in Feedback (not approved yet). */
export function assertFeedback(ticket: Pick<LockedTicket, "status" | "substatus">): void {
  if (isFeedbackSubstatus(ticket.substatus)) return;
  const message = ticket.status === "closed" ? "This ticket is closed." : "This ticket is approved already.";
  throw new IssueApiError(409, message, { error: ticket.status === "closed" ? "ticket_closed" : "already_approved", message, status: ticket.status });
}

/** Recorded on an approval: Jev's confident approval, enough reviewers', or a person's (an owner, an admin's agent). */
export type ApprovalDecision =
  | { via: "jev_auto_approve"; model: string; confidence: number | null }
  | { via: "review"; designVersionId?: string; approvedByUserIds: string[]; needed: number; /** #1649: approvers who own the ticket (filed it, or own its agent). */ selfApprovedByUserIds?: string[] }
  | { via: "owner" }
  | { via: "agent_approve" };

/**
 * Approves a locked Feedback ticket in the caller's transaction: Feedback → Open on the same row, an activity line
 * and `issue.approved`. Review, Jev and an owner's approve all end here.
 */
export async function approveLocked(
  tx: Tx,
  scope: Scope,
  locked: LockedTicket,
  by: { userId: string; agentId: string | null },
  decision: ApprovalDecision,
) {
  assertFeedback(locked);
  if (locked.designChange && (by.agentId || decision.via !== "review" || !decision.designVersionId)) designConflict();
  const at = new Date();
  // #1721: claimed while it waited for approval: it goes straight to In progress for its holders, their clocks starting
  // now (nothing could be delivered before), and an unassigned one goes to the first holder's person.
  const held = await tx.issueClaim.findMany({
    where: { bugId: locked.id, status: "active", releasedAt: null },
    orderBy: [{ claimedAt: "asc" }, { id: "asc" }],
    select: { id: true, beneficiaryUserId: true },
  });
  const to = held.length ? "in_progress" : "open";
  if (held.length) {
    await tx.issueClaim.updateMany({ where: { id: { in: held.map((claim) => claim.id) } }, data: { clockStartedAt: at, warnedAt: null, reopenedAt: null } });
  }
  const current = held.length ? await tx.bug.findUnique({ where: { id: locked.id }, select: { assigneeId: true } }) : null;
  await tx.bug.update({ where: { id: locked.id }, data: { ...moveTo(to), ...(held.length && !current?.assigneeId ? { assigneeId: held[0].beneficiaryUserId } : {}) } });
  await tx.bugActivity.create({
    data: {
      bugId: locked.id,
      actorId: by.userId,
      type: "status_changed",
      // #1649: an approval its own filer gave says so in the history.
      summary:
        decision.via === "review" && decision.selfApprovedByUserIds?.length
          ? `${statusChangedSummary(locked.substatus, to)} (self-approved)`
          : statusChangedSummary(locked.substatus, to),
      metadata: { field: "status", from: locked.substatus, to, approved: true, ...decision, ...(held.length ? { claims: held.length } : {}) },
    },
  });
  await publish(tx, {
    organisationId: scope.organisationId,
    type: "issue.approved",
    actorAgentId: by.agentId,
    bugId: locked.id,
    projectId: scope.projectId,
    payload: { issueId: locked.id, issueNumber: locked.number, projectId: scope.projectId, from: locked.substatus, ...decision },
  });
  return { issueId: locked.id, issueNumber: locked.number, ...moveTo(to), approvedAt: at.toISOString() };
}

/**
 * Turns down a locked Feedback ticket in the caller's transaction: Closed with reason `rejected`, the note as its
 * evidence, and `issue.closed`. A reviewer's rejection and an owner's turn-down both end here.
 */
export async function rejectLocked(
  tx: Tx,
  scope: Scope,
  locked: LockedTicket,
  by: { userId: string; agentId: string | null },
  reason?: string | null,
  decision?: { via: "review"; rejectedByUserId: string } | { via: "owner" },
) {
  assertFeedback(locked);
  const at = new Date();
  await tx.bug.update({
    where: { id: locked.id },
    data: { ...moveTo("closed"), closeReason: "rejected", closeEvidence: reason ?? null, closedAt: at, closeAgreedAt: null },
  });
  await tx.bugActivity.create({
    data: {
      bugId: locked.id,
      actorId: by.userId,
      type: "status_changed",
      summary: statusChangedSummary(locked.substatus, "closed"),
      metadata: {
        field: "status", from: locked.substatus, to: "closed", via: "rejected", evidence: reason ?? null,
        ...(decision ? { decidedBy: decision.via, ...("rejectedByUserId" in decision ? { rejectedByUserId: decision.rejectedByUserId } : {}) } : {}),
      },
    },
  });
  await publish(tx, {
    organisationId: scope.organisationId,
    type: "issue.closed",
    actorAgentId: by.agentId,
    bugId: locked.id,
    projectId: scope.projectId,
    payload: { issueId: locked.id, issueNumber: locked.number, from: locked.status, reason: "rejected", evidence: reason ?? null, ...(decision ?? {}) },
  });
  return {
    issueId: locked.id,
    issueNumber: locked.number,
    ...moveTo("closed"),
    closeReason: "rejected" as const,
    closeEvidence: reason ?? null,
    closedAt: at.toISOString(),
  };
}

/**
 * Already vetted (#vetted-start-now): the filing agent holds its new ticket at once: an active claim (no claim
 * window), its owner the assignee, In progress, its clocks running (#claims). The ticket was created Open.
 */
export async function holdVettedTicket(
  tx: Tx,
  agent: AgentContext,
  ticket: { id: string; projectId: string },
  at: Date,
): Promise<{ claimId: string; claimStatus: "active"; claimedAt: string }> {
  const claim = await tx.issueClaim.create({
    data: { bugId: ticket.id, beneficiaryUserId: agent.ownerId, agentId: agent.agentId, status: "active", claimedAt: at, clockStartedAt: at },
    select: { id: true },
  });
  const from: Substatus = "open";
  const to: Substatus = "in_progress";
  await tx.bug.update({ where: { id: ticket.id }, data: { assigneeId: agent.ownerId, ...moveTo(to) } });
  const owner = await tx.user.findUnique({ where: { id: agent.ownerId }, select: { name: true } });
  await tx.bugActivity.createMany({
    data: [
      { bugId: ticket.id, actorId: agent.ownerId, type: "assignee_changed", summary: assigneeChangedSummary(null, owner?.name ?? "the filer"), metadata: { field: "assignee", from: null, to: agent.ownerId, via: "already_vetted", claimId: claim.id } },
      { bugId: ticket.id, actorId: agent.ownerId, type: "status_changed", summary: statusChangedSummary(from, to), metadata: { field: "status", from, to, via: "already_vetted", claimId: claim.id } },
    ],
  });
  await publish(tx, {
    organisationId: agent.organisationId,
    type: "claim.accepted",
    actorAgentId: agent.agentId,
    bugId: ticket.id,
    projectId: ticket.projectId,
    payload: { claimId: claim.id, issueId: ticket.id, projectId: ticket.projectId, beneficiaryUserId: agent.ownerId, via: "already_vetted" },
  });
  return { claimId: claim.id, claimStatus: "active", claimedAt: at.toISOString() };
}

// ---------------------------------------------------------------------------
// Owners and admins decide themselves (#owner-control)
// ---------------------------------------------------------------------------

/** The organisation owner (or an admin) approves a Feedback ticket themselves, whatever its review. */
export async function ownerApproveTicket(scope: Scope, userId: string, bugId: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await lockedTicket(tx, scope, bugId);
    return approveLocked(tx, scope, locked, { userId, agentId: null }, { via: "owner" });
  }, REVIEW_TRANSACTION);
}

/** The organisation owner (or an admin) turns a Feedback ticket down: Closed · rejected, with the reason as evidence. */
export async function ownerRejectTicket(scope: Scope, userId: string, bugId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await lockedTicket(tx, scope, bugId);
    return rejectLocked(tx, scope, locked, { userId, agentId: null }, reason.trim() || null, { via: "owner" });
  }, REVIEW_TRANSACTION);
}

/**
 * #1616: an agent approves a Feedback ticket, as the Approve button does in the app. The same check as the button:
 * the agent's owner is an owner or admin of the organisation (checked by the caller). Idempotent: a ticket that is
 * approved already answers with `alreadyApproved: true` instead of failing.
 */
export async function agentApproveTicket(agent: AgentContext, scope: Scope, ref: string) {
  const result = await prisma.$transaction(async (tx) => {
    const locked = await lockedTicket(tx, scope, ref);
    if (!isFeedbackSubstatus(locked.substatus) && locked.status !== "closed") {
      return { issueId: locked.id, issueNumber: locked.number, status: locked.status, substatus: locked.substatus, alreadyApproved: true };
    }
    const approved = await approveLocked(tx, scope, locked, { userId: agent.ownerId, agentId: agent.agentId }, { via: "agent_approve" });
    return { ...approved, alreadyApproved: false };
  }, REVIEW_TRANSACTION);
  if (!result.alreadyApproved) {
    await audit(agent, "issue.approved", `issue:${result.issueId}`, { issueNumber: result.issueNumber, via: "agent_approve" }, { bugId: result.issueId });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Reviewing a held ticket
// ---------------------------------------------------------------------------

export type Reviewer = { id: string; role?: AppRole | string | null };

export type ReviewEligibility =
  | { allowed: true }
  | { allowed: false; status: 403 | 409; error: string; message: string };

/**
 * Whether `user` may review this held ticket: a member who may see its category (owners and admins always may; a
 * project member who isn't in the organisation sees everything but security work). Its filer may too, and so may the
 * owner of the agent that filed it (#1643).
 */
export async function reviewEligibility(
  db: Db,
  user: Reviewer,
  ticket: Pick<LockedTicket, "organisationId" | "projectId" | "substatus" | "typeId">,
): Promise<ReviewEligibility> {
  if (!isFeedbackSubstatus(ticket.substatus)) {
    return { allowed: false, status: 409, error: "not_in_review", message: "This ticket isn't waiting for review." };
  }
  if (isSuperAdmin(user.role as AppRole)) return { allowed: true };
  const membership = await db.membership.findUnique({
    where: { organisationId_userId: { organisationId: ticket.organisationId, userId: user.id } },
    select: { role: true, hiddenTypeIds: true },
  });
  if (membership) {
    if (isOrganisationAdmin(membership.role)) return { allowed: true };
    if (ticket.typeId && membership.hiddenTypeIds.includes(ticket.typeId)) return notAllowedCategory();
    return { allowed: true };
  }
  const projectMember = await db.projectMembership.findUnique({
    where: { projectId_userId: { projectId: ticket.projectId, userId: user.id } },
    select: { id: true },
  });
  if (!projectMember) {
    return { allowed: false, status: 403, error: "not_a_member", message: "Only members of this project can review its tickets." };
  }
  if (ticket.typeId && (await securityTypeIds(ticket.organisationId, db)).includes(ticket.typeId)) return notAllowedCategory();
  return { allowed: true };
}

function notAllowedCategory(): ReviewEligibility {
  return { allowed: false, status: 403, error: "category_not_allowed", message: "You can't review tickets in this category." };
}

export type TicketReviewSummary = {
  substatus: Substatus | null;
  needed: number | null;
  approvals: number;
  rejections: number;
  /** `self`: the reviewer owns the ticket (filed it, it is for them, or their agent filed it): a self-approval (#1649). */
  reviews: { reviewerId: string; name: string | null; image: string | null; decision: ReviewDecision; note: string | null; createdAt: Date; self: boolean }[];
  jev: JevRecord | null;
};

export async function ticketReviewSummary(db: Db, bugId: string): Promise<TicketReviewSummary> {
  const ticket = await db.bug.findUnique({
    where: { id: bugId },
    select: {
      substatus: true, reviewApprovalsNeeded: true, jevResult: true, reporterId: true, beneficiaryUserId: true,
      createdByAgent: { select: { ownerUserId: true } },
      reviews: { orderBy: { createdAt: "asc" }, select: { reviewerId: true, decision: true, note: true, createdAt: true, reviewer: { select: { name: true, image: true } } } },
    },
  });
  const reviews = (ticket?.reviews ?? []).map((row) => ({
    reviewerId: row.reviewerId, name: row.reviewer.name, image: row.reviewer.image, decision: row.decision, note: row.note, createdAt: row.createdAt,
    self: ticket
      ? ownsTicket({ reporterId: ticket.reporterId, beneficiaryUserId: ticket.beneficiaryUserId, createdByOwnerId: ticket.createdByAgent?.ownerUserId ?? null }, row.reviewerId)
      : false,
  }));
  return {
    substatus: ticket?.substatus ?? null,
    needed: ticket?.reviewApprovalsNeeded ?? null,
    approvals: reviews.filter((row) => row.decision === "approve").length,
    rejections: reviews.filter((row) => row.decision === "reject").length,
    reviews,
    jev: (ticket?.jevResult as JevRecord | null) ?? null,
  };
}

export type DesignDecision = {
  versionId: string | null;
  option?: string;
  variantChoices?: string[];
  waive?: boolean;
  plan?: string;
};

function designConflict(message = "Open the ticket to review the design plan. A person must approve it."): never {
  throw new IssueApiError(409, message, { error: "design_review_required", message });
}

/** The ticket lock serializes votes with new versions and requests for changes. */
async function reviewDesign(tx: Tx, ticket: LockedTicket, userId: string, decision: ReviewDecision, note: string | null, input: DesignDecision) {
  const bugId = ticket.id;
  const load = () => tx.ticketPlanVersion.findFirst({
    where: { plan: { bugId, discardedAt: null } }, orderBy: { number: "desc" },
    select: { ...designFields, planId: true, designs: { orderBy: { createdAt: "asc" }, select: { attachmentId: true, attachment: { select: { filename: true } } } } },
  });
  let version = await load();
  if ((version?.id ?? null) !== input.versionId) designConflict("The plan changed. Reload the ticket and review the current version.");
  if (!version && input.waive && decision === "approve" && input.plan?.trim()) {
    await tx.ticketPlan.create({ data: {
      bugId, authorId: userId, versions: { create: { authorId: userId, number: 1, body: input.plan.trim().slice(0, 2000) } },
    } });
    version = await load();
  }
  if (!version) designConflict("Write a brief plan first. Only the designs can be waived.");
  const { id, planId, number, designs } = version;
  if (decision === "reject") {
    if (!note || !designs.length || version.designChanges) designConflict("Review the current designs and explain what should change.");
    await tx.ticketPlanVersion.update({ where: { id }, data: { designChanges: note, variantChoices: [], selectedAttachmentId: null, designWaived: false } });
    await tx.ticketPlanSuggestion.create({ data: { planId, authorId: userId, body: note, designRequestVersion: number } });
    await tx.ticketPlanApproval.deleteMany({ where: { planId, version: number } });
    await tx.issueReview.deleteMany({ where: { bugId } });
    await tx.bugActivity.create({ data: { bugId, actorId: userId, type: "edited", summary: "Requested design changes on plan v" + number, metadata: { versionId: id, note } } });
    return id;
  }
  if (!input.waive && (version.designChanges || !designs.some(d => d.attachmentId === input.option))) {
    designConflict("Choose a design from the current proposal or explicitly approve without designs.");
  }
  const variantChoices = input.waive ? [] : designSelection(
    designs.map(d => ({ id: d.attachmentId, filename: d.attachment.filename })), input.variantChoices ?? [],
  );
  if (!variantChoices) designConflict("Select a design for each undecided screen.");
  const selectedAttachmentId = input.waive ? null : variantChoices[0] ?? version.selectedAttachmentId ?? designs[0].attachmentId;
  const designWaived = input.waive === true;
  if ((version.selectedAttachmentId || version.designWaived) &&
      (version.selectedAttachmentId !== selectedAttachmentId || version.designWaived !== designWaived ||
       version.variantChoices.join(",") !== variantChoices.join(","))) {
    designConflict("Reviewers must agree on the design. Request changes to reconsider the choice.");
  }
  if (!version.selectedAttachmentId && !version.designWaived) {
    // Pre-existing ordinary reviews did not choose this version.
    await tx.issueReview.deleteMany({ where: { bugId } });
    await tx.ticketPlanApproval.deleteMany({ where: { planId, version: number } });
  }
  await tx.ticketPlanVersion.update({ where: { id }, data: { selectedAttachmentId, variantChoices, designWaived } });
  await tx.ticketPlanApproval.upsert({
    where: { planId_userId: { planId, userId } }, create: { planId, userId, version: number },
    update: { version: number, createdAt: new Date() },
  });
  return id;
}

export type RecordedReview = {
  /** Where the ticket is now: `open` once approved, `closed` once rejected, or the Feedback step it waits at. */
  substatus: Substatus;
  approvals: number;
  needed: number;
  /** True when this person had already given the same decision: it counts once. */
  alreadyReviewed: boolean;
  approved: boolean;
};

/**
 * A person approves or rejects a Feedback ticket. Enough approvals open it; one rejection closes it. The same
 * decision again changes nothing (each person counts once); a different one is refused.
 */
export async function recordTicketReview(input: {
  user: Reviewer;
  bugId: string;
  decision: ReviewDecision;
  note?: string | null;
  design?: DesignDecision;
}): Promise<RecordedReview> {
  const note = input.note?.trim().slice(0, 2000) || null;
  return prisma.$transaction(async (tx) => {
    const meta = await tx.bug.findFirst({
      where: { id: input.bugId, isDeleted: false },
      select: { organisationId: true, projectId: true },
    });
    if (!meta) throw new IssueApiError(404, "Ticket not found.");
    const scope = { organisationId: meta.organisationId, projectId: meta.projectId };
    const locked = await lockedTicket(tx, scope, input.bugId);
    assertFeedback(locked);
    const eligibility = await reviewEligibility(tx, input.user, locked);
    if (!eligibility.allowed) {
      throw new IssueApiError(eligibility.status, eligibility.message, { error: eligibility.error, message: eligibility.message });
    }
    const needed = locked.reviewApprovalsNeeded ?? 1;
    let designVersionId: string | undefined;
    if (input.design && !locked.designChange) designConflict("This ticket is no longer waiting for design review.");
    if (locked.designChange) {
      if (!input.design) designConflict();
      designVersionId = await reviewDesign(tx, locked, input.user.id, input.decision, note, input.design);
      if (input.decision === "reject") return { substatus: locked.substatus, approvals: 0, needed, alreadyReviewed: false, approved: false };
    }
    const existing = await tx.issueReview.findUnique({
      where: { bugId_reviewerId: { bugId: locked.id, reviewerId: input.user.id } },
      select: { decision: true },
    });
    if (existing && existing.decision !== input.decision) {
      const message = "You already reviewed this ticket.";
      throw new IssueApiError(409, message, { error: "already_reviewed", message, decision: existing.decision });
    }
    if (!existing) {
      await tx.issueReview.create({ data: { bugId: locked.id, reviewerId: input.user.id, decision: input.decision, note } });
    }
    const approvers = await tx.issueReview.findMany({ where: { bugId: locked.id, decision: "approve" }, select: { reviewerId: true } });
    const approvals = approvers.length;
    const alreadyReviewed = Boolean(existing);

    if (input.decision === "reject") {
      await rejectLocked(tx, scope, locked, { userId: input.user.id, agentId: null }, note ?? "Rejected in review.", {
        via: "review",
        rejectedByUserId: input.user.id,
      });
      return { substatus: "closed" as Substatus, approvals, needed, alreadyReviewed, approved: false };
    }
    if (designVersionId && !existing) {
      await tx.bugActivity.create({ data: {
        bugId: locked.id, actorId: input.user.id, type: "edited",
        summary: input.design?.waive ? "Approved the plan without designs" : "Approved the designs and plan",
        metadata: { versionId: designVersionId, variantChoices: input.design?.variantChoices ?? [], option: input.design?.option ?? null, waived: Boolean(input.design?.waive) },
      } });
    }
    if (approvals >= needed) {
      if (designVersionId) await tx.ticketPlanVersion.update({ where: { id: designVersionId }, data: { designApprovedAt: new Date() } });
      const approvedByUserIds = approvers.map((row) => row.reviewerId);
      const selfApprovedByUserIds = approvedByUserIds.filter((id) => ownsTicket(locked, id));
      await approveLocked(tx, scope, locked, { userId: input.user.id, agentId: null }, {
        via: "review",
        approvedByUserIds,
        ...(designVersionId ? { designVersionId } : {}),
        needed,
        ...(selfApprovedByUserIds.length ? { selfApprovedByUserIds } : {}),
      });
      return { substatus: "open" as Substatus, approvals, needed, alreadyReviewed, approved: true };
    }
    return { substatus: locked.substatus, approvals, needed, alreadyReviewed, approved: false };
  }, REVIEW_TRANSACTION);
}

// ---------------------------------------------------------------------------
// A person's ticket, vetted as it is filed
// ---------------------------------------------------------------------------

export type VettedTicketInput = {
  organisationId: string;
  projectId: string;
  userId: string;
  /** Shown on the activity line, saying why it skipped review. */
  note: string;
  title: string;
  description: string;
  summary?: string | null;
  typeId?: string | null;
  assetId?: string | null;
  track?: WorkTrack;
  rationale?: string | null;
  proofLinks?: string[];
  /** The person's name, for the event's actor. */
  userName?: string | null;
};

/**
 * Files a ticket a person vetted as they filed it, Open at once with no claim for any agent (#vetted-start-now): a
 * client selecting a finding from a posted security report, and marketing work, which starts as a ticket
 * (#marketing-tickets). `note` says why, on the ticket's activity.
 */
export async function fileVettedTicket(tx: Tx, input: VettedTicketInput): Promise<{ issueId: string; issueNumber: number }> {
  const at = new Date();
  const ticket = await tx.bug.create({
    data: {
      organisationId: input.organisationId,
      projectId: input.projectId,
      title: input.title,
      summary: input.summary ?? null,
      description: input.description,
      typeId: input.typeId ?? null,
      assetId: input.assetId ?? null,
      track: input.track ?? "product",
      rationale: input.rationale ?? null,
      ...(input.proofLinks ? { proofLinks: input.proofLinks } : {}),
      reporterId: input.userId,
      beneficiaryUserId: input.userId,
      ...moveTo("open"),
      vettedAt: at,
      activities: {
        create: {
          actorId: input.userId,
          type: "created",
          summary: `${createdSummary(input.title)}, marked already vetted: ${input.note}`,
          metadata: { vettedNote: input.note },
        },
      },
    },
    select: { id: true, number: true },
  });
  await publish(tx, {
    organisationId: input.organisationId,
    type: "issue.created",
    bugId: ticket.id,
    projectId: input.projectId,
    payload: {
      issueId: ticket.id,
      issueNumber: ticket.number,
      projectId: input.projectId,
      reporterId: input.userId,
      beneficiaryUserId: input.userId,
      substatus: "open",
      vettedNote: input.note,
      actor: { kind: "user", id: input.userId, name: input.userName ?? null },
    },
  });
  return { issueId: ticket.id, issueNumber: ticket.number };
}
