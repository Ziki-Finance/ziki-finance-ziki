import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { idleInProgress } from "@/lib/agent-api/idle";
import { strandedDelivery } from "@/lib/agent-api/stranded-delivery";
import { issueChangePayload } from "@/lib/agent-api/web-events";
import { requireLevel } from "@/lib/agents/levels";
import { reviewerConflict, ReviewerNotIndependentError } from "@/lib/agents/independence";
import { statusChangedSummary } from "@/lib/activity-log";
import { parseIssueRef, resolveIssueRef } from "@/lib/issue-ref";
import { moveTo } from "@/lib/issue-substatus";

/**
 * `POST /api/v1/issues/{id}/reclaim` (#idle): a manager agent takes idle In
 * progress work that nobody holds back to Open (`reclaimIdleIssue`). A claim's
 * own clocks release undelivered work (#claims, lib/agent-api/claims.ts), so
 * held work is never reclaimed here. Anything else is refused (409 `not_stale`).
 */
export async function reclaimIssue(agent: AgentContext, projectId: string, issueRef: string) {
  const ref = parseIssueRef(issueRef);
  const bug = await resolveIssueRef(prisma, ref, { organisationId: agent.organisationId });
  const row = bug && await prisma.bug.findFirst({
    where: { id: bug.id, organisationId: agent.organisationId, projectId, isDeleted: false },
    select: { id: true, number: true, organisationId: true, projectId: true },
  });
  if (!row) throw new IssueApiError(404, "Issue not found in this project.");
  // #idle: In progress work nobody holds, idle past the window, is a manager's call.
  const idle = await idleInProgress(row.id);
  if (idle && !idle.claim) return reclaimIdleIssue(agent, row);
  const message = "Nothing to reclaim: this issue is not idle In progress work that nobody holds. A claim's own clocks release undelivered work.";
  throw new IssueApiError(409, message, { error: "not_stale", message });
}

/**
 * #idle: a manager agent takes idle In progress work that nobody holds back to
 * Open (lib/agent-api/idle.ts). Any manager (or merger) agent may, the owner's
 * own included (#owner-agents), except the agent holding the claim. A linked
 * pull request with enough good judgements is delivered instead
 * (deliver_stranded), never reclaimed. The issue
 * goes to Open with no assignee, the activity log and an `issue.updated` event
 * record it with the reason `idle`, and the pull request link, if any, stays.
 */
async function reclaimIdleIssue(
  agent: AgentContext,
  row: { id: string; number: number; organisationId: string; projectId: string },
) {
  requireLevel(agent, "manager");
  const reviewed = await prisma.bug.findUnique({
    where: { id: row.id },
    select: {
      reporterId: true,
      beneficiaryUserId: true,
      assigneeId: true,
      createdByAgent: { select: { ownerUserId: true } },
      claims: { select: { status: true, releasedAt: true, beneficiaryUserId: true, agentId: true, dispatcherUserId: true, agent: { select: { ownerUserId: true } } } },
    },
  });
  const conflict = reviewed ? reviewerConflict({ id: agent.agentId, ownerUserId: agent.ownerId }, reviewed) : null;
  if (conflict) {
    const message = new ReviewerNotIndependentError(conflict).message;
    throw new IssueApiError(403, message, { error: "not_independent", message });
  }
  const stranded = await strandedDelivery(row.id);
  if (stranded && stranded.goodVerdicts >= stranded.needed) {
    const message = "Its linked pull request has enough good judgements: deliver it on its author's behalf instead of reclaiming it.";
    throw new IssueApiError(409, message, { error: "stranded_delivery", message });
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${row.id} FOR NO KEY UPDATE`;
    // Re-check after locking: an update, a claim or another manager may have won the race.
    const idle = await idleInProgress(row.id, tx);
    if (!idle || idle.claim) {
      const message = "Nothing to reclaim: this issue is no longer idle In progress work that nobody holds.";
      throw new IssueApiError(409, message, { error: "not_stale", message });
    }
    const bug = await tx.bug.findUnique({ where: { id: row.id }, select: { assigneeId: true } });
    const reopened = await tx.bug.updateMany({
      where: { id: row.id, organisationId: row.organisationId, projectId: row.projectId, isDeleted: false, status: "in_progress" },
      data: { ...moveTo("open"), assigneeId: null },
    });
    if (reopened.count !== 1) {
      const message = "Nothing to reclaim: this issue is no longer In progress.";
      throw new IssueApiError(409, message, { error: "not_stale", message });
    }
    await tx.bugActivity.create({
      data: {
        bugId: row.id,
        actorId: agent.ownerId,
        type: "status_changed",
        summary: statusChangedSummary("in_progress", "open"),
        metadata: { field: "status", from: "in_progress", to: "open", via: "idle", lastUpdate: idle.lastUpdate.toISOString() },
      },
    });
    await publish(tx, {
      organisationId: row.organisationId,
      type: "issue.updated",
      actorAgentId: agent.agentId,
      bugId: row.id,
      projectId: row.projectId,
      payload: {
        issueId: row.id,
        projectId: row.projectId,
        ...issueChangePayload({ ...moveTo("open"), assigneeId: null }),
        reason: "idle",
        previousStatus: "in_progress",
        previousAssigneeId: bug?.assigneeId ?? null,
        lastUpdate: idle.lastUpdate.toISOString(),
      },
    });
    return { lastUpdate: idle.lastUpdate, previousAssigneeId: bug?.assigneeId ?? null };
  });
  await audit(agent, "issue.updated", `issue:${row.id}`, {
    reason: "idle",
    from: "in_progress",
    to: "open",
    previousAssigneeId: result.previousAssigneeId,
    lastUpdate: result.lastUpdate.toISOString(),
  }, { bugId: row.id });
  return { issueId: row.id, issueNumber: row.number, claimId: null, reason: "idle" as const, ...moveTo("open") };
}
