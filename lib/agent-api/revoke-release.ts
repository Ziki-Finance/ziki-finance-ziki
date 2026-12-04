import type { Prisma } from "@prisma/client";
import { audit } from "@/lib/agents/audit";
import { publish } from "@/lib/agent-api/events";
import { handOnAfterRelease } from "@/lib/agent-api/claims";

/**
 * Hands back the work of an agent that is being revoked (#523).
 *
 * A revoked key can't deliver, so its open claims would hold their issues
 * until their clocks lost them. Inside the revoke transaction this:
 * - releases every live claim (holding, or waiting in a claim window) with
 *   `releaseReason: "revoked"`;
 * - reopens the issue when no other claim holds it, as any release does
 *   (lib/agent-api/claims.ts `handOnAfterRelease`);
 * - publishes `claim.released` and writes an audit row per claim.
 * The released issues wait in Open for someone to take them.
 */
export async function releaseWorkOfRevokedAgent(
  tx: Prisma.TransactionClient,
  input: { agentId: string; organisationId: string; actorUserId: string; now: Date; /** Only this project's work (#agent-removal). */ projectId?: string },
): Promise<{
  releasedClaims: number;
}> {
  const { agentId, organisationId, actorUserId, now, projectId } = input;
  // Only this organisation's work: every caller hands back one organisation at a time, and an
  // on-call guest removed from a client's workspace keeps its work at home.
  const open = await tx.issueClaim.findMany({
    where: { agentId, releasedAt: null, bug: { organisationId, ...(projectId ? { projectId } : {}) } },
    select: { id: true, bugId: true },
    orderBy: { bugId: "asc" },
  });

  let releasedClaims = 0;
  for (const candidate of open) {
    await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${candidate.bugId} FOR NO KEY UPDATE`;
    // Re-read after locking: another release may have won the race.
    const claim = await tx.issueClaim.findFirst({
      where: { id: candidate.id, releasedAt: null },
      select: { id: true, bugId: true, beneficiaryUserId: true },
    });
    if (!claim) continue;
    await tx.issueClaim.update({
      where: { id: claim.id },
      data: { status: "released", releasedAt: now, releaseReason: "revoked" },
    });
    // #claims: back to Open when no other claim holds it; else another holder's person becomes the assignee.
    await handOnAfterRelease(tx, claim, actorUserId);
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
