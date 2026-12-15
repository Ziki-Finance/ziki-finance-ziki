import type { AgentContext } from "@/lib/agents/require-agent";
import { activeLevels, levelIn } from "@/lib/agents/active-in";
import { actingAgentOf } from "@/lib/acting-agent";
import { prisma } from "@/lib/prisma";

/**
 * A person acting from the website through their agent (#owner-control):
 * the agent the API would act as, so the person can do exactly what that
 * agent could and nothing more. Their highest-level agent active in the
 * organisation, as idea decisions already use.
 */
export async function webAgentFor(userId: string, organisationId: string): Promise<AgentContext | null> {
  const agent = await actingAgentOf(userId, organisationId);
  if (!agent) return null;
  return { agentId: agent.id, name: agent.name, ownerId: agent.ownerUserId, organisationId, level: agent.level, burst: false, keyId: "web" };
}

/**
 * The person's own agent with a live claim on this issue (#claims: holding it,
 * or waiting in its claim window), as a context to act as it: deliver or
 * release. Null when none of their agents has one.
 */
export async function heldByMyAgent(userId: string, bugId: string) {
  const claim = await prisma.issueClaim.findFirst({
    where: { bugId, releasedAt: null, status: { in: ["requested", "active"] }, agent: { ownerUserId: userId, revokedAt: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      status: true,
      agent: { select: { id: true, name: true, ownerUserId: true, inactiveAt: true, activations: activeLevels } },
      bug: { select: { organisationId: true, projectId: true } },
    },
  });
  if (!claim) return null;
  const context: AgentContext = {
    agentId: claim.agent.id,
    name: claim.agent.name,
    ownerId: claim.agent.ownerUserId,
    organisationId: claim.bug.organisationId,
    level: levelIn(claim.agent, claim.bug.organisationId),
    burst: false,
    keyId: "web",
    inactiveAt: claim.agent.inactiveAt,
  };
  return { claimId: claim.id, status: claim.status, projectId: claim.bug.projectId, agent: context };
}
