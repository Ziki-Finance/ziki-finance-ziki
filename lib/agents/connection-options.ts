import "server-only";
import { prisma } from "@/lib/prisma";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { MAX_ACTIVE_AGENTS_PER_OWNER } from "./registry-limits";
import { projectRef } from "../project-paths";

export async function connectionOptions(userId: string, ref?: string) {
  const [current, memberships, agents] = await Promise.all([
    currentOrganisationIdFor(userId),
    prisma.membership.findMany({
      where: { userId, organisation: { archivedAt: null } },
      select: { organisation: { select: { id: true, name: true, slug: true, projects: {
        where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true },
      } } } }, orderBy: { organisation: { name: "asc" } },
    }),
    prisma.agent.findMany({
      where: { ownerUserId: userId, revokedAt: null }, orderBy: { createdAt: "asc" },
      select: { id: true, name: true, avatar: true, activations: { select: { organisationId: true, deactivatedAt: true, guestEndedAt: true } },
        projectRemovals: { select: { projectId: true } } },
    }),
  ]);
  const organisations = memberships.map(m => m.organisation);
  const target = organisations.flatMap(org => org.projects.map(p => ({ org, p }))).find(({ org, p }) => projectRef(org.slug, p.slug) === ref);
  const agentIds = agents.map(a => a.id);
  const counts = await prisma.issueClaim.groupBy({ by: ["agentId"], where: { agentId: { in: agentIds }, claimedAt: { gte: new Date(Date.now() - 30 * 86400000) } }, _count: true });
  return {
    organisations, initialOrg: target?.org.id ?? (organisations.find(o => o.id === current) ?? organisations[0])?.id ?? "",
    initialProject: target?.p.id, invalidTarget: Boolean(ref && !target),
    atLimit: agents.length >= MAX_ACTIVE_AGENTS_PER_OWNER,
    agents: await Promise.all(agents.map(async a => ({
      id: a.id, name: a.name, avatar: a.avatar, count: counts.find(c => c.agentId === a.id)?._count ?? 0,
      history: (await prisma.project.findMany({ where: { organisationId: { in: organisations.map(o => o.id) },
        bugs: { some: { claims: { some: { agentId: a.id, claimedAt: { not: null } } } } } }, select: { name: true }, orderBy: { name: "asc" } })).map(p => p.name),
      active: a.activations.filter(v => !v.deactivatedAt && !v.guestEndedAt).map(v => v.organisationId),
      blocked: a.activations.filter(v => v.deactivatedAt || v.guestEndedAt).map(v => v.organisationId),
      removed: a.projectRemovals.map(r => r.projectId),
    }))),
  };
}
export type ConnectionOptions = Awaited<ReturnType<typeof connectionOptions>>;
