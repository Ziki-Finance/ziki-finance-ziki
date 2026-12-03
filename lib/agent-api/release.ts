import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { assigneeChangedSummary, statusChangedSummary } from "@/lib/activity-log";
import { parseIssueRef, resolveIssueRef } from "@/lib/issue-ref";
import { moveTo } from "@/lib/issue-substatus";
import { notifyLater } from "@/lib/notify";

const id = z.string().trim().min(1).max(191);

export const releaseSchema = z.object({
  projectId: id.optional(),
  /** Why the agent is giving the work back, shown in the audit log. */
  reason: z.string().trim().max(500).optional(),
}).strict();

/**
 * An agent gives back an issue it holds (#547): releases an active claim it
 * can't finish, without waiting for a heartbeat to lapse.
 *
 * - Only the agent holding the claim can release it.
 * - releaseReason is "agent". It doesn't count as a silence release, so giving
 *   work back promptly is never penalised the way going quiet is.
 * - The issue goes back to Open and unassigned, unless a person has
 *   reassigned or resolved it since, or the work was already delivered.
 */
export async function releaseClaim(agent: AgentContext, projectId: string, issueRef: string, reason?: string) {
  let reopenedBug: { id: string; title: string; reporterId: string } | null = null;
  const result = await prisma.$transaction(async (tx) => {
    // #605: the path may be the readable number (`123`, `ZE-123`) or the id, as on reads.
    const ref = parseIssueRef(issueRef);
    const bugId = ref.kind === "id" ? ref.id : (await resolveIssueRef(tx, ref, { organisationId: agent.organisationId }))?.id;
    if (!bugId) throw new IssueApiError(404, "Issue not found in this project.");
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Bug" WHERE "id" = ${bugId} AND "organisationId" = ${agent.organisationId} AND "projectId" = ${projectId} AND "isDeleted" = false FOR NO KEY UPDATE`;
    if (!locked.length) throw new IssueApiError(404, "Issue not found in this project.");
    const claim = await tx.issueClaim.findFirst({
      where: { bugId, agentId: agent.agentId, releasedAt: null, status: "active" },
      include: { beneficiary: { select: { name: true } } },
    });
    if (!claim) throw new IssueApiError(409, "This agent holds no claim on this issue.");
    const now = new Date();
    const releaseReason = "agent";
    await tx.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason } });

    const bug = await tx.bug.findFirstOrThrow({
      where: { id: bugId },
      select: { id: true, title: true, reporterId: true, status: true, assigneeId: true, projectId: true, pullRequestUrl: true },
    });
    let reopened = false;
    const otherOpen = await tx.issueClaim.count({ where: { bugId, releasedAt: null, id: { not: claim.id } } });
    // A delivered fix stays where it got to (#one-status): only an undelivered one goes back to Open.
    if (!otherOpen && bug.status === "in_progress" && !bug.pullRequestUrl && bug.assigneeId === claim.beneficiaryUserId) {
      await tx.bug.update({ where: { id: bugId }, data: { assigneeId: null, ...moveTo("open") } });
      await tx.bugActivity.createMany({ data: [
        { bugId, actorId: claim.beneficiaryUserId, type: "assignee_changed", summary: assigneeChangedSummary(claim.beneficiary.name, null), metadata: { field: "assignee", from: claim.beneficiaryUserId, to: null } },
        { bugId, actorId: claim.beneficiaryUserId, type: "status_changed", summary: statusChangedSummary("in_progress", "open"), metadata: { field: "status", from: "in_progress", to: "open" } },
      ] });
      reopened = true;
      reopenedBug = { id: bugId, title: bug.title, reporterId: bug.reporterId };
    }
    await publish(tx, { organisationId: agent.organisationId, type: "claim.released", actorAgentId: agent.agentId, bugId,
      payload: { claimId: claim.id, issueId: bugId, beneficiaryUserId: claim.beneficiaryUserId, reason: releaseReason, ...(reason ? { note: reason } : {}) } });

    return { claimId: claim.id, issueId: bugId, reason: releaseReason, reopened };
  }, { maxWait: 10000, timeout: 15000 });
  if (reopenedBug) {
    const { id, title, reporterId } = reopenedBug as { id: string; title: string; reporterId: string };
    notifyLater({ kind: "status_changed", actorId: agent.ownerId, actorName: agent.name, bugId: id, bugTitle: title, reporterId, from: "in_progress", to: "open" });
  }
  return result;
}
