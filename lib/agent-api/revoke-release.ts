import type { Prisma } from "@prisma/client";
import { audit } from "@/lib/agents/audit";
import { publish } from "@/lib/agent-api/events";
import { assigneeChangedSummary, statusChangedSummary } from "@/lib/activity-log";
import { moveTo } from "@/lib/issue-substatus";

/**
 * Hands back the work of an agent that is being revoked (#523).
 *
 * A revoked key can't heartbeat or deliver, so its open claims would hold
 * their issues forever. Inside the revoke transaction this:
 * - releases every active claim with `releaseReason: "revoked"`;
 * - reopens the issue when this was its only open claim, the same way the
 *   silence release does (a person's later reassignment or resolution is kept);
 * - publishes `claim.released` and writes an audit row per claim.
 * The released issues wait in Open for someone to take them.
 */
export async function releaseWorkOfRevokedAgent(
  tx: Prisma.TransactionClient,
  input: { agentId: string; organisationId: string; actorUserId: string; now: Date },
): Promise<{
  releasedClaims: number;
}> {
  const { agentId, organisationId, actorUserId, now } = input;
  // Only this organisation's work: every caller hands back one organisation at a time, and an
  // on-call guest removed from a client's workspace keeps its work at home.
  const open = await tx.issueClaim.findMany({
    where: { agentId, releasedAt: null, status: "active", bug: { organisationId } },
    select: { id: true, bugId: true },
    orderBy: { bugId: "asc" },
  });

  let releasedClaims = 0;
  for (const candidate of open) {
    await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${candidate.bugId} FOR NO KEY UPDATE`;
    // Re-read after locking: another release may have won the race.
    const claim = await tx.issueClaim.findFirst({
      where: { id: candidate.id, releasedAt: null, status: "active" },
      select: { id: true, bugId: true, beneficiaryUserId: true },
    });
    if (!claim) continue;
    await tx.issueClaim.update({
      where: { id: claim.id },
      data: { status: "released", releasedAt: now, releaseReason: "revoked" },
    });
    const otherOpen = await tx.issueClaim.count({
      where: { bugId: claim.bugId, releasedAt: null, id: { not: claim.id } },
    });
    const issueBefore = !otherOpen
      ? await tx.bug.findUnique({
          where: { id: claim.bugId },
          select: { assigneeId: true, assignee: { select: { name: true } } },
        })
      : null;
    if (!otherOpen) {
      const reopened = await tx.bug.updateMany({
        // A delivered fix stays where it got to (#one-status).
        where: { id: claim.bugId, organisationId, isDeleted: false, assigneeId: claim.beneficiaryUserId, status: "in_progress", pullRequestUrl: null },
        data: { assigneeId: null, ...moveTo("open") },
      });
      if (reopened.count) {
        await tx.bugActivity.createMany({ data: [
          { bugId: claim.bugId, actorId: actorUserId, type: "assignee_changed", summary: assigneeChangedSummary(issueBefore?.assignee?.name ?? null, null), metadata: { field: "assignee", from: claim.beneficiaryUserId, to: null } },
          { bugId: claim.bugId, actorId: actorUserId, type: "status_changed", summary: statusChangedSummary("in_progress", "open"), metadata: { field: "status", from: "in_progress", to: "open" } },
        ] });
      }
    }
    await publish(tx, {
      organisationId,
      type: "claim.released",
      actorAgentId: agentId,
      bugId: claim.bugId,
      payload: { claimId: claim.id, issueId: claim.bugId, beneficiaryUserId: claim.beneficiaryUserId, reason: "revoked" },
    });
    await audit({ agentId, organisationId }, "claim.released", claim.bugId, { claimId: claim.id, reason: "revoked" }, {
      db: tx,
      bugId: claim.bugId,
      actorUserId,
    });
    releasedClaims++;
  }

  return { releasedClaims };
}
