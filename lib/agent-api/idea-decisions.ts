import type { Prisma, Substatus, WorkTrack } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { carryIdeaCommentsToIssue } from "@/lib/idea-comments";
import type { AgentContext } from "@/lib/agents/require-agent";
import { requireLevel } from "@/lib/agents/levels";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { parseIssueRef } from "@/lib/issue-ref";
import { assigneeChangedSummary, createdSummary, statusChangedSummary } from "@/lib/activity-log";
import { duplicateRef, IDEA_WITHDRAWN_REASON, withdrawnNotArchivableMessage, type ArchiveIdeaInput, type WithdrawIdeaInput } from "@/lib/idea-archive";
import { moveTo } from "@/lib/issue-substatus";
import { workflowFor } from "@/lib/workflow";
import { trackRules } from "@/lib/marketing/track";
import { assertHumanApprovalSatisfied } from "@/lib/human-approval";
import { recountPriority } from "@/lib/priority";

/**
 * What happens to an open idea (#idea-table, #jev-review): it becomes an issue, is rejected, archived or withdrawn.
 *
 * Ideas take no votes. Jev judges each new idea as it is filed (lib/idea-review.ts): a confident `auto_approve` makes
 * it an issue at once; otherwise it is held for review until enough people (not its filer) approve it, and one
 * reviewer's rejection rejects it. An idea filed as already vetted becomes an issue at once. An organisation's owner or
 * admin may still accept, reject or archive an open idea themselves (#owner-control), and a manager agent archives an
 * obsolete one.
 */

/** Recorded on a conversion that skipped review because the person who filed the idea said it was already vetted. */
export type VettedDecision = { via: "already_vetted"; decidedByUserId: string; decidedByAgentId: string | null; vettedNote: string };

/** Recorded on a conversion that review decided (#jev-review): Jev's confident approval, or enough people's. */
export type ReviewDecision =
  | { via: "jev_auto_approve"; model: string; confidence: number | null }
  | { via: "review"; approvedByUserIds: string[]; needed: number };

type Tx = Prisma.TransactionClient;
type Scope = { organisationId: string; projectId: string };

export type LockedIdea = {
  id: string;
  number: number;
  organisationId: string;
  projectId: string;
  status: string;
  track: WorkTrack;
  source: string;
  reporterId: string;
  beneficiaryUserId: string;
  createdByOwnerId: string | null;
  reviewState: string | null;
  reviewApprovalsNeeded: number | null;
};

const IDEA_NOT_FOUND = "Idea not found in this project.";

/** `ref` is the idea's number or id. Locks the row for the rest of the transaction. */
export async function lockedIdea(tx: Tx, scope: Scope, ref: string): Promise<LockedIdea> {
  const parsed = parseIssueRef(ref);
  const byNumber = parsed.kind === "number" ? parsed.number : null;
  const byId = parsed.kind === "id" ? parsed.id : null;
  const rows = await tx.$queryRaw<LockedIdea[]>`
    SELECT i."id", i."number", i."organisationId", i."projectId", i."status"::text AS "status", i."track"::text AS "track", i."source",
           i."reporterId", i."beneficiaryUserId", a."ownerUserId" AS "createdByOwnerId",
           i."reviewState"::text AS "reviewState", i."reviewApprovalsNeeded"
    FROM "Idea" i
    LEFT JOIN "Agent" a ON a."id" = i."createdByAgentId"
    WHERE i."organisationId" = ${scope.organisationId}
      AND i."projectId" = ${scope.projectId}
      AND i."isDeleted" = false
      AND (i."id" = ${byId} OR i."number" = ${byNumber})
    FOR NO KEY UPDATE OF i
  `;
  if (!rows.length) throw new IssueApiError(404, IDEA_NOT_FOUND);
  return rows[0];
}

/** The idea's owner: its reporter, the person it is for, or the owner of the agent that filed it. */
export function ownsIdea(idea: Pick<LockedIdea, "reporterId" | "beneficiaryUserId" | "createdByOwnerId">, userId: string): boolean {
  return idea.reporterId === userId || idea.beneficiaryUserId === userId || idea.createdByOwnerId === userId;
}

export function assertOpenIdea(idea: Pick<LockedIdea, "status">): void {
  if (idea.status === "converted") {
    const message = "This idea is an issue now.";
    throw new IssueApiError(409, message, { error: "idea_converted", message });
  }
  if (idea.status === "rejected") {
    const message = "This idea was rejected.";
    throw new IssueApiError(409, message, { error: "idea_rejected", message });
  }
  if (idea.status === "archived") {
    const message = "This idea was archived.";
    throw new IssueApiError(409, message, { error: "idea_archived", message });
  }
  if (idea.status !== "open") throw new IssueApiError(409, "This idea is not open.", { error: "idea_not_open", message: "This idea is not open." });
}

/**
 * Already vetted (#vetted-start-now): the person who filed the idea says it was
 * vetted elsewhere (an internal dev's own task, for example), so it skips the
 * queue. In the transaction that creates the idea it becomes an issue that
 * counts as confirmed (`vettedAt`), and the agent that filed it holds it at
 * once: In progress with an active claim, with no confirmation or assignment
 * to wait for. Everything from delivery on (testing, review, merge) is unchanged.
 * The note says where it was
 * approved; it is shown on the issue's activity and kept on the event and the
 * audit log.
 */
export async function convertVettedIdea(tx: Tx, agent: AgentContext, projectId: string, ideaId: string, vettedNote: string) {
  const scope = { organisationId: agent.organisationId, projectId };
  const locked = await lockedIdea(tx, scope, ideaId);
  assertOpenIdea(locked);
  const by = { userId: agent.ownerId, agentId: agent.agentId };
  const converted = await convertLocked(tx, scope, locked, by, { via: "already_vetted", decidedByUserId: by.userId, decidedByAgentId: agent.agentId, vettedNote });
  // Where it started, for the activity line: Open when the project needs no confirmations (#workflow-gates).
  const startedAt = trackRules(locked.track).convertsTo;
  const from = startedAt === "requires_confirmation" && (await workflowFor(projectId, tx)).confirmationsNeeded === 0 ? "open" : startedAt;
  const held = await holdVettedIssue(tx, agent, { id: converted.issueId, projectId, from }, new Date(converted.convertedAt));
  return { ...converted, ...held };
}

/**
 * A person's idea that is vetted as it is filed, converted without a claim for any agent: it starts Open. A client
 * selecting a finding from a posted security report, and marketing work, which starts as a ticket (#marketing-tickets).
 * `note` says why, on the issue's activity.
 */
export async function convertClientVettedIdea(
  tx: Tx,
  scope: Scope,
  ideaId: string,
  userId: string,
  note = "Selected by the client from a posted security report.",
) {
  const locked = await lockedIdea(tx, scope, ideaId);
  assertOpenIdea(locked);
  return convertLocked(tx, scope, locked, { userId, agentId: null }, {
    via: "already_vetted",
    decidedByUserId: userId,
    decidedByAgentId: null,
    vettedNote: note,
  });
}


/**
 * The filing agent takes its vetted issue (#vetted-start-now): an active claim
 * at once (no claim window), its owner the assignee, In progress, its clocks
 * running (#claims).
 */
async function holdVettedIssue(
  tx: Tx,
  agent: AgentContext,
  issue: { id: string; projectId: string; from: Substatus },
  at: Date,
): Promise<{ claimId: string; claimStatus: "active"; claimedAt: string }> {
  const claim = await tx.issueClaim.create({
    data: { bugId: issue.id, beneficiaryUserId: agent.ownerId, agentId: agent.agentId, status: "active", claimedAt: at, clockStartedAt: at },
    select: { id: true },
  });
  const to: Substatus = "in_progress";
  await tx.bug.update({ where: { id: issue.id }, data: { assigneeId: agent.ownerId, ...moveTo(to) } });
  const owner = await tx.user.findUnique({ where: { id: agent.ownerId }, select: { name: true } });
  await tx.bugActivity.createMany({
    data: [
      { bugId: issue.id, actorId: agent.ownerId, type: "assignee_changed", summary: assigneeChangedSummary(null, owner?.name ?? "the filer"), metadata: { field: "assignee", from: null, to: agent.ownerId, via: "already_vetted", claimId: claim.id } },
      { bugId: issue.id, actorId: agent.ownerId, type: "status_changed", summary: statusChangedSummary(issue.from, to), metadata: { field: "status", from: issue.from, to, via: "already_vetted", claimId: claim.id } },
    ],
  });
  await publish(tx, {
    organisationId: agent.organisationId,
    type: "claim.accepted",
    actorAgentId: agent.agentId,
    bugId: issue.id,
    projectId: issue.projectId,
    payload: { claimId: claim.id, issueId: issue.id, projectId: issue.projectId, beneficiaryUserId: agent.ownerId, via: "already_vetted" },
  });
  return { claimId: claim.id, claimStatus: "active", claimedAt: at.toISOString() };
}

/**
 * Converts a locked open idea in the caller's transaction: creates the issue
 * from the idea's report and files, marks the idea converted by `by.agentId`
 * (null when a person or review decided it) and publishes `issue.converted`.
 * Review (#jev-review), an already-vetted filing and an owner's accept all end
 * here. An idea that went through review is live (`reviewState`); its review
 * stands in for the human approval gate, which it replaces for new ideas.
 */
export async function convertLocked(
  tx: Tx,
  scope: Scope,
  locked: LockedIdea,
  by: { userId: string; agentId: string | null },
  decision?: VettedDecision | ReviewDecision,
) {
  const { projectId } = scope;
  if (locked.reviewState === null) await assertHumanApprovalSatisfied(tx, { kind: "idea", id: locked.id });
  const idea = await tx.idea.findUniqueOrThrow({
    where: { id: locked.id },
    select: {
      title: true, summary: true, description: true, typeId: true, assetId: true, proofLinks: true,
      reporterId: true, beneficiaryUserId: true, createdByAgentId: true,
    },
  });
  const at = new Date();
  const rules = trackRules(locked.track);
  // A vetted idea a person files starts Open (#vetted-start-now), and so does every idea in a project that needs no
  // confirmations (#workflow-gates): there is nothing to wait for at Requires confirmation.
  const { confirmationsNeeded } = await workflowFor(projectId, tx);
  const startsOpen =
    (decision?.via === "already_vetted" && by.agentId === null) ||
    (rules.convertsTo === "requires_confirmation" && confirmationsNeeded === 0);
  const issue = await tx.bug.create({
    data: {
      organisationId: scope.organisationId,
      projectId,
      title: idea.title,
      summary: idea.summary,
      description: idea.description,
      typeId: idea.typeId,
      // The marketing asset it is about (#marketing-assets) carries over.
      assetId: idea.assetId,
      proofLinks: idea.proofLinks,
      reporterId: idea.reporterId,
      beneficiaryUserId: idea.beneficiaryUserId,
      createdByAgentId: idea.createdByAgentId,
      track: locked.track,
      ...moveTo(startsOpen ? "open" : rules.convertsTo),
      // #vetted-start-now: counts as confirmed (lib/issue-stage.ts).
      ...(decision?.via === "already_vetted" ? { vettedAt: at } : {}),
      activities: {
        create: {
          actorId: idea.reporterId,
          type: "created",
          // A vetted idea says so on the issue's activity, with who vouched for it.
          summary: decision?.via === "already_vetted" ? `${createdSummary(idea.title)}, marked already vetted: ${decision.vettedNote}` : createdSummary(idea.title),
          metadata: { fromIdea: locked.number, ...(decision?.via === "already_vetted" ? { vettedNote: decision.vettedNote } : {}) },
        },
      },
    },
    select: { id: true, number: true },
  });

  // The report's files come with it; they stay readable from the idea too.
  await tx.attachment.updateMany({ where: { ideaId: locked.id }, data: { bugId: issue.id } });
  // #idea-comments: so does its discussion, which the issue then shows.
  await carryIdeaCommentsToIssue(tx, locked.id, issue.id);
  // #security-findings: a private finding follows its idea onto the issue (the issue keeps the placeholder text).
  await tx.securityFinding.updateMany({ where: { ideaId: locked.id }, data: { bugId: issue.id } });
  // #1573: its priority votes move to the issue, which then has the same priority.
  await tx.priorityVote.updateMany({ where: { ideaId: locked.id }, data: { bugId: issue.id, ideaId: null } });
  await recountPriority(tx, { bugId: issue.id });
  await tx.idea.update({
    where: { id: locked.id },
    data: {
      status: "converted",
      convertedAt: at,
      convertedByAgentId: by.agentId,
      issueId: issue.id,
      ...(locked.reviewState !== null ? { reviewState: "live" as const } : {}),
    },
  });
  await publish(tx, {
    organisationId: scope.organisationId,
    type: "issue.converted",
    actorAgentId: by.agentId,
    bugId: issue.id,
    payload: {
      ideaId: locked.id,
      ideaNumber: locked.number,
      issueId: issue.id,
      issueNumber: issue.number,
      projectId,
      ...(decision ?? {}),
    },
  });
  return {
    ideaId: locked.id,
    ideaNumber: locked.number,
    issueId: issue.id,
    issueNumber: issue.number,
    convertedAt: at.toISOString(),
  };
}

/**
 * Rejects a locked open idea in the caller's transaction and publishes `idea.rejected`. A reviewer's rejection
 * (#jev-review, `decision.via: "review"`) and an owner's turn-down both end here.
 */
export async function rejectLocked(
  tx: Tx,
  scope: Scope,
  locked: LockedIdea,
  by: { userId: string; agentId: string | null },
  reason?: string | null,
  decision?: { via: "review"; rejectedByUserId: string },
) {
  const at = new Date();
  await tx.idea.update({
    where: { id: locked.id },
    data: {
      status: "rejected",
      rejectedAt: at,
      rejectedByAgentId: by.agentId,
      ...(reason !== undefined ? { rejectReason: reason } : {}),
      ...(locked.reviewState !== null ? { reviewState: "rejected" as const } : {}),
    },
  });
  await publish(tx, {
    organisationId: scope.organisationId,
    type: "idea.rejected",
    actorAgentId: by.agentId,
    projectId: scope.projectId,
    payload: {
      ideaId: locked.id,
      ideaNumber: locked.number,
      projectId: scope.projectId,
      ...(reason ? { rejectReason: reason } : {}),
      ...(decision ?? {}),
    },
  });
  return {
    ideaId: locked.id,
    ideaNumber: locked.number,
    status: "rejected" as const,
    rejectedAt: at.toISOString(),
    rejectReason: reason ?? null,
  };
}

/**
 * A manager agent archives an obsolete open idea (#idea-archive), whatever its
 * votes: it is already implemented, a duplicate of another idea or issue,
 * filed in the wrong project, or has no content to act on, with the evidence.
 * Its owner's own ideas included (#793): a manager agent acts for its owner, as
 * it may confirm, judge and resolve the owner's own work. It leaves the open
 * list and review. Nothing is paid or taken.
 */
export async function archiveIdea(agent: AgentContext, projectId: string, ideaRef: string, input: Omit<ArchiveIdeaInput, "projectId">) {
  requireLevel(agent, "manager");
  // Withdrawing is the owner's own step (withdrawIdea); a manager can't archive with it.
  if (input.reason === IDEA_WITHDRAWN_REASON) throw withdrawnNotArchivable();
  const archived = await prisma.$transaction(async (tx) => {
    const locked = await lockedIdea(tx, { organisationId: agent.organisationId, projectId }, ideaRef);
    assertOpenIdea(locked);
    if (input.duplicateOfIdea !== undefined) {
      const original = await tx.idea.findFirst({
        where: { organisationId: agent.organisationId, number: input.duplicateOfIdea, isDeleted: false, NOT: { id: locked.id } },
        select: { id: true },
      });
      if (!original) {
        const message = `There is no other idea #${input.duplicateOfIdea} in this organisation.`;
        throw new IssueApiError(422, message, { error: "duplicate_not_found", message });
      }
    }
    if (input.duplicateOfIssue !== undefined) {
      const original = await tx.bug.findFirst({
        where: { organisationId: agent.organisationId, number: input.duplicateOfIssue, isDeleted: false },
        select: { id: true },
      });
      if (!original) {
        const message = `There is no issue #${input.duplicateOfIssue} in this organisation.`;
        throw new IssueApiError(422, message, { error: "duplicate_not_found", message });
      }
    }
    const at = new Date();
    const duplicateOf = duplicateRef(input);
    await tx.idea.update({
      where: { id: locked.id },
      data: {
        status: "archived",
        archiveReason: input.reason,
        archiveEvidence: input.evidence,
        archiveDuplicateOf: duplicateOf,
        archivedAt: at,
        archivedByAgentId: agent.agentId,
      },
    });
    await publish(tx, {
      organisationId: agent.organisationId,
      type: "idea.archived",
      actorAgentId: agent.agentId,
      projectId,
      payload: { ideaId: locked.id, ideaNumber: locked.number, projectId, reason: input.reason, duplicateOf },
    });
    return {
      ideaId: locked.id,
      ideaNumber: locked.number,
      status: "archived" as const,
      reason: input.reason,
      evidence: input.evidence,
      duplicateOf,
      archivedAt: at.toISOString(),
    };
  });
  await audit(agent, "idea.archived", `idea:${archived.ideaId}`, {
    reason: archived.reason,
    evidence: archived.evidence,
    duplicateOf: archived.duplicateOf,
  });
  return archived;
}

function withdrawnNotArchivable(): IssueApiError {
  const message = withdrawnNotArchivableMessage;
  return new IssueApiError(422, message, { error: "invalid_reason", message, field: "reason" });
}

/** Who withdraws an idea: its owner, through one of their agents (any level) or in the web app. */
export type IdeaWithdrawer = { organisationId: string; userId: string; agentId: string | null };

/**
 * The idea's owner withdraws their own open idea (#idea-withdraw): it is
 * archived with reason `withdrawn`, the same archived status a manager's
 * archive gives, with optional `evidence` (why it is obsolete). Only the
 * idea's owner may (its reporter, the person it is for, or the owner of the
 * agent that filed it), through any of their agents or in the web app; the
 * archive route can't use this reason. It leaves the open list and conversion
 * and review. Nothing is paid.
 */
export async function withdrawIdea(withdrawer: IdeaWithdrawer, projectId: string, ideaRef: string, input: Omit<WithdrawIdeaInput, "projectId"> = {}) {
  const evidence = input.evidence?.trim() ? input.evidence.trim() : null;
  const withdrawn = await prisma.$transaction(async (tx) => {
    const locked = await lockedIdea(tx, { organisationId: withdrawer.organisationId, projectId }, ideaRef);
    if (!ownsIdea(locked, withdrawer.userId)) {
      const message = "Only the idea's owner can withdraw it.";
      throw new IssueApiError(403, message, { error: "not_idea_owner", message });
    }
    if (locked.status !== "open") {
      const message = "Only an open idea can be withdrawn.";
      throw new IssueApiError(409, message, { error: "idea_not_open", message, status: locked.status });
    }
    const at = new Date();
    await tx.idea.update({
      where: { id: locked.id },
      data: {
        status: "archived",
        archiveReason: IDEA_WITHDRAWN_REASON,
        archiveEvidence: evidence,
        archiveDuplicateOf: null,
        archivedAt: at,
        archivedByAgentId: withdrawer.agentId,
      },
    });
    await publish(tx, {
      organisationId: withdrawer.organisationId,
      type: "idea.archived",
      actorAgentId: withdrawer.agentId,
      projectId,
      payload: {
        ideaId: locked.id, ideaNumber: locked.number, projectId, reason: IDEA_WITHDRAWN_REASON, duplicateOf: null,
        withdrawnByUserId: withdrawer.userId,
      },
    });
    return {
      ideaId: locked.id,
      ideaNumber: locked.number,
      status: "archived" as const,
      reason: IDEA_WITHDRAWN_REASON,
      evidence,
      archivedAt: at.toISOString(),
    };
  });
  // The agent audit log keeps an agent's withdrawal; a person's is in the event.
  if (withdrawer.agentId) {
    await audit({ agentId: withdrawer.agentId, organisationId: withdrawer.organisationId }, "idea.archived", `idea:${withdrawn.ideaId}`, {
      reason: withdrawn.reason,
      evidence: withdrawn.evidence,
    });
  }
  return withdrawn;
}

/**
 * The organisation owner decides an idea themselves (#owner-control): accept
 * it as an issue whatever its review, reject it, or archive
 * it, without an agent. The caller has checked they are an owner or admin of
 * the idea's organisation. The records name no agent; `userId` is the owner.
 */
export async function ownerConvertIdea(scope: Scope, userId: string, ideaId: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await lockedIdea(tx, scope, ideaId);
    assertOpenIdea(locked);
    return convertLocked(tx, scope, locked, { userId, agentId: null });
  });
}

export async function ownerRejectIdea(scope: Scope, userId: string, ideaId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const locked = await lockedIdea(tx, scope, ideaId);
    assertOpenIdea(locked);
    return rejectLocked(tx, scope, locked, { userId, agentId: null }, reason.trim() || null);
  });
}

export async function ownerArchiveIdea(scope: Scope, ideaId: string, input: Pick<ArchiveIdeaInput, "reason" | "evidence">) {
  if (input.reason === IDEA_WITHDRAWN_REASON) throw withdrawnNotArchivable();
  return prisma.$transaction(async (tx) => {
    const locked = await lockedIdea(tx, scope, ideaId);
    assertOpenIdea(locked);
    await tx.idea.update({
      where: { id: locked.id },
      data: { status: "archived", archiveReason: input.reason, archiveEvidence: input.evidence, archivedAt: new Date(), archivedByAgentId: null },
    });
    await publish(tx, {
      organisationId: scope.organisationId,
      type: "idea.archived",
      actorAgentId: null,
      projectId: scope.projectId,
      payload: { ideaId: locked.id, ideaNumber: locked.number, projectId: scope.projectId, reason: input.reason, duplicateOf: null },
    });
    return { ideaId: locked.id, ideaNumber: locked.number };
  });
}

/**
 * #1616: an agent turns an idea into an issue, as the Convert button does in the app. The same check as the button:
 * the agent's owner is an owner or admin of the organisation (`ownerIsAdmin`, checked by the caller). Idempotent:
 * an idea that is already an issue answers with that issue (`alreadyConverted: true`) instead of failing.
 */
export async function agentConvertIdea(agent: AgentContext, scope: Scope, ideaRef: string) {
  const result = await prisma.$transaction(async (tx) => {
    const locked = await lockedIdea(tx, scope, ideaRef);
    if (locked.status === "converted") {
      const idea = await tx.idea.findUniqueOrThrow({ where: { id: locked.id }, select: { convertedAt: true, issue: { select: { id: true, number: true } } } });
      if (idea.issue) {
        return {
          ideaId: locked.id,
          ideaNumber: locked.number,
          issueId: idea.issue.id,
          issueNumber: idea.issue.number,
          convertedAt: idea.convertedAt?.toISOString() ?? null,
          alreadyConverted: true,
        };
      }
    }
    assertOpenIdea(locked);
    const converted = await convertLocked(tx, scope, locked, { userId: agent.ownerId, agentId: agent.agentId });
    return { ...converted, alreadyConverted: false };
  });
  if (!result.alreadyConverted) {
    await audit(agent, "idea.converted", `idea:${result.ideaId}`, { issueId: result.issueId, issueNumber: result.issueNumber, via: "agent_convert" });
  }
  return result;
}

