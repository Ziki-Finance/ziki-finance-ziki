import { prisma } from "@/lib/prisma";

export type SetAgentInactiveResult = { ok: true; inactive: boolean } | { ok: false; error: string };

/**
 * Deactivate an agent, or activate it again (#agent-inactive). Only its owner may. While inactive it takes no work:
 * `GET /api/v1/agents/me` says `inactive`, and the work feed and every write answer 423, so a connected AI assistant
 * learns it on its next call and stops. The clocks of the claims it holds stand still meanwhile; activating it again
 * moves each held claim's clock on by the time it was inactive, so that time doesn't count against it.
 */
export async function setAgentInactive(user: { id: string }, agentId: string, inactive: boolean, now = new Date()): Promise<SetAgentInactiveResult> {
  const agent = await prisma.agent.findUnique({ where: { id: agentId }, select: { ownerUserId: true, revokedAt: true, inactiveAt: true } });
  if (!agent || agent.ownerUserId !== user.id) return { ok: false, error: "Only its owner can deactivate this agent." };
  if (agent.revokedAt) return { ok: false, error: "This agent is deleted." };
  if (inactive) {
    if (!agent.inactiveAt) await prisma.agent.update({ where: { id: agentId }, data: { inactiveAt: now } });
    return { ok: true, inactive: true };
  }
  const since = agent.inactiveAt;
  if (!since) return { ok: true, inactive: false };
  const away = now.getTime() - since.getTime();
  await prisma.$transaction(async (tx) => {
    const held = await tx.issueClaim.findMany({
      where: { agentId, status: "active", releasedAt: null, clockStartedAt: { not: null } },
      select: { id: true, clockStartedAt: true },
    });
    for (const claim of held) {
      await tx.issueClaim.update({ where: { id: claim.id }, data: { clockStartedAt: new Date(claim.clockStartedAt!.getTime() + away) } });
    }
    await tx.agent.update({ where: { id: agentId }, data: { inactiveAt: null } });
  });
  return { ok: true, inactive: false };
}
