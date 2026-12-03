import type { AgentLevel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AGENT_LEVELS } from "@/lib/agents/levels";
import { activeIn, activeLevels, levelIn } from "@/lib/agents/active-in";

/**
 * The agent a person acts through from the web (lib/web-agent.ts): the
 * highest-level agent they own in this organisation, not revoked, so its vote
 * weight backs what they do; among equals, the oldest.
 */
export async function actingAgentOf(userId: string, organisationId: string) {
  const agents = await prisma.agent.findMany({
    where: { ownerUserId: userId, ...activeIn(organisationId), revokedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, ownerUserId: true, activations: activeLevels },
  });
  const ranked = agents.map(({ activations, ...agent }) => ({ ...agent, organisationId, level: levelIn({ activations }, organisationId) }));
  const rank = (level: AgentLevel) => AGENT_LEVELS.indexOf(level);
  // Highest level first; among equals, the oldest (the query's order).
  return ranked.reduce<(typeof ranked)[number] | null>((best, agent) => (!best || rank(agent.level) > rank(best.level) ? agent : best), null);
}
