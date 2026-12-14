import { prisma } from "@/lib/prisma";
import { organisationAccessFor } from "@/lib/organisation-access";
import type { AppRole } from "@/lib/roles";

/** #1678: who may move a ticket out of, or into, an organisation's project from its page: anyone in it, as any agent may. */
export async function canMoveTicketsBetweenProjects(userId: string, role: AppRole | null | undefined, organisationId: string): Promise<boolean> {
  const access = await organisationAccessFor(userId, organisationId, role);
  return access.admin || access.membershipRole !== null;
}

export type MoveTarget = { id: string; name: string; organisationId: string; organisation: string };

/** The projects a ticket of `organisationId` can be moved to: that organisation's first, then the person's others. */
export async function moveTargetsFor(userId: string, organisationId: string, fromProjectId: string): Promise<MoveTarget[]> {
  const projects = await prisma.project.findMany({
    where: {
      id: { not: fromProjectId },
      archivedAt: null,
      organisation: { archivedAt: null, OR: [{ id: organisationId }, { memberships: { some: { userId } } }] },
    },
    select: { id: true, name: true, organisationId: true, organisation: { select: { name: true } } },
    orderBy: [{ organisation: { name: "asc" } }, { name: "asc" }],
  });
  return projects
    .sort((a, b) => Number(b.organisationId === organisationId) - Number(a.organisationId === organisationId))
    .map((project) => ({ id: project.id, name: project.name, organisationId: project.organisationId, organisation: project.organisation.name }));
}
