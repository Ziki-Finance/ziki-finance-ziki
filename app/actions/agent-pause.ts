"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { publish } from "@/lib/agent-api/events";

export async function setAgentPaused(agentId: string, paused: boolean) {
  const user = await requireUser();
  const result = await prisma.$transaction(async (tx) => {
    // Serialize repeated pause/resume requests before reading the clock.
    await tx.$queryRaw`SELECT "id" FROM "Agent" WHERE "id" = ${agentId} AND "ownerUserId" = ${user.id} FOR UPDATE`;
    const agent = await tx.agent.findFirst({
      where: { id: agentId, ownerUserId: user.id, revokedAt: null },
      select: { id: true, pausedAt: true },
    });
    if (!agent) return { ok: false as const, error: "Agent not found." };
    if (paused === Boolean(agent.pausedAt)) return { ok: true as const };
    const now = new Date();
    if (paused) {
      await tx.agent.update({ where: { id: agentId }, data: { pausedAt: now } });
      const offers = await tx.issueClaim.findMany({
        where: { agentId, status: "offered", releasedAt: null },
        select: { id: true, bugId: true, beneficiaryUserId: true, bug: { select: { organisationId: true } } },
      });
      await tx.issueClaim.updateMany({
        where: { agentId, status: "offered", releasedAt: null },
        data: { status: "released", releasedAt: now, releaseReason: "paused" },
      });
      for (const offer of offers) {
        await publish(tx, { organisationId: offer.bug.organisationId, type: "claim.released", actorAgentId: agentId, bugId: offer.bugId,
          payload: { claimId: offer.id, issueId: offer.bugId, beneficiaryUserId: offer.beneficiaryUserId, reason: "paused" } });
      }
      return { ok: true as const };
    }

    const pausedAt = agent.pausedAt!;
    const duration = now.getTime() - pausedAt.getTime();
    const claims = await tx.issueClaim.findMany({
      where: { agentId, status: "active", releasedAt: null },
      select: { id: true, claimedAt: true, lastHeartbeatAt: true, deliverBy: true, waitingOnOwnerSince: true },
    });
    for (const claim of claims) {
      await tx.issueClaim.update({
        where: { id: claim.id },
        data: {
          // claimedAt is historical. Use it only as the heartbeat fallback.
          lastHeartbeatAt: (claim.lastHeartbeatAt ?? claim.claimedAt)
            ? new Date((claim.lastHeartbeatAt ?? claim.claimedAt)!.getTime() + duration) : null,
          deliverBy: claim.deliverBy ? new Date(claim.deliverBy.getTime() + duration) : null,
          waitingOnOwnerSince: claim.waitingOnOwnerSince ? new Date(claim.waitingOnOwnerSince.getTime() + duration) : null,
        },
      });
    }
    await tx.agent.update({ where: { id: agentId }, data: { pausedAt: null } });
    return { ok: true as const };
  });
  if (!result.ok) return result;
  revalidatePath("/agents/mine");
  revalidatePath("/[org]/[project]/[number]", "page");
  return result;
}
