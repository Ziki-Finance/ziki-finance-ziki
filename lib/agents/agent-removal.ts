import { prisma } from "@/lib/prisma";
import { activeIn } from "@/lib/agents/active-in";
import { audit } from "@/lib/agents/audit";
import { deactivateAgent } from "@/lib/agents/registry";
import { removeMembership } from "@/lib/membership-admin";
import { releaseWorkOfRevokedAgent } from "@/lib/agent-api/revoke-release";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import type { AppRole } from "@/lib/roles";

/**
 * Removing an agent (#agent-removal), from the ⋯ menu on a project's Settings → Agents, or several from All agents
 * (lib/agents/bulk-removal.ts):
 * - from the project (its owner or an organisation admin): its key keeps working in the organisation's other projects, but this project's routes refuse
 *   it, and its open work here is handed back (a ProjectAgentRemoval row);
 * - from the organisation: it is switched off there, its keys stop and its open work there is handed back
 *   (deactivateAgent);
 * - its owner from the organisation: the person loses their membership and every one of their agents is switched
 *   off there, its work handed back (removeMembership, then the hand-back).
 */
export type RemovalActor = { id: string; role?: AppRole | null };
export type RemovalResult = { ok: true } | { ok: false; error: string };

export const REMOVED_FROM_PROJECT = "This agent was removed from this project by an organisation admin.";

/** Whether the agent was removed from the project. */
export async function isRemovedFromProject(agentId: string, projectId: string): Promise<boolean> {
  const row = await prisma.projectAgentRemoval.findUnique({ where: { projectId_agentId: { projectId, agentId } }, select: { id: true } });
  return row !== null;
}

export async function removeAgentFromProject(actor: RemovalActor, input: { agentId: string; projectId: string }): Promise<RemovalResult> {
  const [project, agent] = await Promise.all([
    prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true, organisationId: true } }),
    prisma.agent.findUnique({ where: { id: input.agentId }, select: { id: true, ownerUserId: true } }),
  ]);
  if (!project || !agent) return { ok: false, error: "That agent or project doesn't exist." };
  // Its owner, or an organisation admin.
  const byOwner = agent.ownerUserId === actor.id;
  if (!byOwner && !(await isAdminOfOrganisation(actor, project.organisationId))) {
    return { ok: false, error: "Only the agent's owner or an organisation admin can remove it from a project." };
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.projectAgentRemoval.upsert({
      where: { projectId_agentId: { projectId: project.id, agentId: agent.id } },
      create: { projectId: project.id, agentId: agent.id, removedByUserId: actor.id },
      update: {},
    });
    const handedBack = await releaseWorkOfRevokedAgent(tx, {
      agentId: agent.id,
      organisationId: project.organisationId,
      projectId: project.id,
      actorUserId: actor.id,
      now,
    });
    await audit(
      { agentId: agent.id, organisationId: project.organisationId },
      "agent.removed_from_project",
      `project:${project.id}`,
      { by: byOwner ? "owner" : "organisation_admin", ...handedBack },
      { actorUserId: actor.id, db: tx },
    );
  });
  return { ok: true };
}

/**
 * An agent's owner from one project (#1740): someone who was let into that project only loses it, and each of their
 * agents is removed from it. A member of the organisation reaches every project, so they can't be removed from one.
 */
export async function removeOwnerFromProject(actor: RemovalActor, input: { agentId: string; projectId: string }): Promise<RemovalResult> {
  const [project, agent] = await Promise.all([
    prisma.project.findUnique({ where: { id: input.projectId }, select: { id: true, organisationId: true } }),
    prisma.agent.findUnique({ where: { id: input.agentId }, select: { ownerUserId: true } }),
  ]);
  if (!project || !agent) return { ok: false, error: "That agent or project doesn't exist." };
  if (!(await isAdminOfOrganisation(actor, project.organisationId))) {
    return { ok: false, error: "Only an organisation admin can remove someone from a project." };
  }
  const [member, own] = await Promise.all([
    prisma.membership.findUnique({
      where: { organisationId_userId: { organisationId: project.organisationId, userId: agent.ownerUserId } },
      select: { id: true },
    }),
    prisma.agent.findMany({ where: { ownerUserId: agent.ownerUserId, ...activeIn(project.organisationId) }, select: { id: true } }),
  ]);
  if (member) return { ok: false, error: "They belong to the organisation, so they can open all its projects. Remove them from the organisation instead." };
  const { count } = await prisma.projectMembership.deleteMany({ where: { projectId: project.id, userId: agent.ownerUserId } });
  if (!count) return { ok: false, error: "They aren't a member of this project." };
  for (const { id } of own) {
    const removed = await removeAgentFromProject(actor, { agentId: id, projectId: project.id });
    if (!removed.ok) return removed;
  }
  return { ok: true };
}

export async function removeAgentFromOrganisation(actor: RemovalActor, input: { agentId: string; organisationId: string }): Promise<RemovalResult> {
  if (!(await isAdminOfOrganisation(actor, input.organisationId))) {
    return { ok: false, error: "Only an organisation admin can remove an agent from the organisation." };
  }
  const result = await deactivateAgent(actor, input.agentId, input.organisationId);
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

export async function removeOwnerFromOrganisation(actor: RemovalActor, input: { agentId: string; organisationId: string }): Promise<RemovalResult> {
  const agent = await prisma.agent.findUnique({ where: { id: input.agentId }, select: { ownerUserId: true } });
  if (!agent) return { ok: false, error: "That agent doesn't exist." };
  if (agent.ownerUserId === actor.id) return { ok: false, error: "You can't remove yourself here. Leave the organisation from its settings." };
  const removed = await removeMembership(prisma, actor, { organisationId: input.organisationId, targetUserId: agent.ownerUserId });
  if (!removed.ok) return { ok: false, error: removed.error };
  // removeMembership switches their agents off here; hand back what they held, too.
  const agents = await prisma.agent.findMany({ where: { ownerUserId: agent.ownerUserId }, select: { id: true } });
  const now = new Date();
  for (const own of agents) {
    await prisma.$transaction((tx) =>
      releaseWorkOfRevokedAgent(tx, { agentId: own.id, organisationId: input.organisationId, actorUserId: actor.id, now }),
    );
  }
  return { ok: true };
}
