import { organisationAccessFor } from "@/lib/organisation-access";
import type { AppRole } from "@/lib/roles";

/** #1678: who may move a ticket to another project from its page: anyone in the organisation, as any agent may. */
export async function canMoveTicketsBetweenProjects(userId: string, role: AppRole | null | undefined, organisationId: string): Promise<boolean> {
  const access = await organisationAccessFor(userId, organisationId, role);
  return access.admin || access.membershipRole !== null;
}
