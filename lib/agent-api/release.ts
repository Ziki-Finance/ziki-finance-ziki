import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { parseIssueRef, resolveIssueRef } from "@/lib/issue-ref";
import { handOnAfterRelease } from "@/lib/agent-api/claims";

const id = z.string().trim().min(1).max(191);

export const releaseSchema = z.object({
  projectId: id.optional(),
  /** Why the agent is giving the work back, shown in the audit log. */
  reason: z.string().trim().max(500).optional(),
}).strict();

/**
 * An agent gives back an issue it holds (#547), or withdraws its claim from a
 * claim window (#claims), without waiting for its clocks to lose it.
 *
 * - Only the agent with the claim can release it.
 * - releaseReason is "agent", with no reputation change: giving work back
 *   promptly is never penalised the way losing it is.
 * - When no other claim holds the issue it goes back to Open and unassigned,
 *   unless the work was already delivered; when another does, that agent's
 *   person becomes the assignee (lib/agent-api/claims.ts `handOnAfterRelease`).
 */
export async function releaseClaim(agent: AgentContext, projectId: string, issueRef: string, reason?: string) {
  return prisma.$transaction(async (tx) => {
    // #605: the path may be the readable number (`123`, `ZE-123`) or the id, as on reads.
    const ref = parseIssueRef(issueRef);
    const bugId = ref.kind === "id" ? ref.id : (await resolveIssueRef(tx, ref, { organisationId: agent.organisationId }))?.id;
    if (!bugId) throw new IssueApiError(404, "Issue not found in this project.");
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Bug" WHERE "id" = ${bugId} AND "organisationId" = ${agent.organisationId} AND "projectId" = ${projectId} AND "isDeleted" = false FOR NO KEY UPDATE`;
    if (!locked.length) throw new IssueApiError(404, "Issue not found in this project.");
    const claim = await tx.issueClaim.findFirst({
      where: { bugId, agentId: agent.agentId, releasedAt: null, status: { in: ["requested", "active"] } },
      select: { id: true, bugId: true, agentId: true, beneficiaryUserId: true, status: true },
    });
    if (!claim) throw new IssueApiError(409, "This agent holds no claim on this issue.");
    const now = new Date();
    const releaseReason = "agent";
    await tx.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason } });
    // A claim still waiting in the window never held the issue: there is nothing to hand on.
    const { reopened } = claim.status === "active" ? await handOnAfterRelease(tx, claim, claim.beneficiaryUserId) : { reopened: false };
    await publish(tx, { organisationId: agent.organisationId, type: "claim.released", actorAgentId: agent.agentId, bugId,
      payload: { claimId: claim.id, issueId: bugId, beneficiaryUserId: claim.beneficiaryUserId, reason: releaseReason, ...(reason ? { note: reason } : {}) } });

    return { claimId: claim.id, issueId: bugId, reason: releaseReason, reopened };
  }, { maxWait: 10000, timeout: 15000 });
}
