import { prisma } from "@/lib/prisma";
import { RECENT_ACTIVITY_MS, WEEK_MS, type AgentActivity } from "@/lib/agents-dock";

/**
 * What each agent did in an organisation lately (#1725), for the agents bar and the All agents page (#1723):
 * - when it last picked up or delivered a ticket, if that was in the last 12 hours;
 * - the tickets it delivered in the last 7 days, one per ticket however often it delivered on it;
 * - the tickets it has in progress now (held, not yet delivered);
 * - its week: the tickets it delivered in the last 7 days or has in progress, each counted once.
 * Agents that did none of that are left out of the map.
 */
export async function agentLately(organisationId: string, agentIds: string[], now = new Date()): Promise<Map<string, AgentActivity>> {
  const result = new Map<string, AgentActivity>();
  if (!agentIds.length) return result;
  const weekAgo = new Date(now.getTime() - WEEK_MS);
  const recentSince = now.getTime() - RECENT_ACTIVITY_MS;
  const [deliveries, held, pickedUp] = await Promise.all([
    prisma.delivery.findMany({
      where: { agentId: { in: agentIds }, createdAt: { gte: weekAgo }, bug: { organisationId } },
      select: { agentId: true, bugId: true, createdAt: true },
    }),
    prisma.issueClaim.findMany({
      where: { agentId: { in: agentIds }, status: "active", releasedAt: null, bug: { organisationId, isDeleted: false } },
      select: { agentId: true, bugId: true, deliveredAt: true, clockStartedAt: true },
    }),
    prisma.issueClaim.findMany({
      where: { agentId: { in: agentIds }, claimedAt: { gte: new Date(recentSince) }, bug: { organisationId } },
      select: { agentId: true, claimedAt: true },
    }),
  ]);
  const entry = (agentId: string) => {
    let found = result.get(agentId);
    if (!found) {
      found = { recentAt: null, deliveredLastWeek: 0, inProgress: 0, weekScore: 0 };
      result.set(agentId, found);
    }
    return found;
  };
  const touchedRecently = (agentId: string, at: Date) => {
    if (at.getTime() < recentSince) return;
    const found = entry(agentId);
    if (found.recentAt === null || at.getTime() > found.recentAt) found.recentAt = at.getTime();
  };
  const delivered = new Map<string, Set<string>>();
  const week = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, agentId: string, bugId: string) => {
    const set = map.get(agentId) ?? new Set<string>();
    set.add(bugId);
    map.set(agentId, set);
  };
  for (const row of deliveries) {
    add(delivered, row.agentId, row.bugId);
    add(week, row.agentId, row.bugId);
    touchedRecently(row.agentId, row.createdAt);
  }
  for (const claim of held) {
    // Delivered and waiting on review: its clock stands still from its delivery until the work is sent back.
    const waitsOnReview = claim.deliveredAt !== null && (!claim.clockStartedAt || claim.deliveredAt >= claim.clockStartedAt);
    if (waitsOnReview) continue;
    entry(claim.agentId).inProgress += 1;
    add(week, claim.agentId, claim.bugId);
  }
  for (const claim of pickedUp) if (claim.claimedAt) touchedRecently(claim.agentId, claim.claimedAt);
  for (const [agentId, bugs] of delivered) entry(agentId).deliveredLastWeek = bugs.size;
  for (const [agentId, bugs] of week) entry(agentId).weekScore = bugs.size;
  return result;
}
