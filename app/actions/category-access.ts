"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { isOrganisationAdmin } from "@/lib/organisation-role";

/**
 * #category-access: an owner or admin turns a type (category) of work on or off for one member, on the member's page.
 * Off, the member doesn't see that type's work anywhere. Owners and admins always see every type.
 */
export async function setMemberTypeAccessAction(
  userId: string,
  typeId: string,
  allowed: boolean,
): Promise<{ ok?: boolean; error?: string }> {
  const user = await requireUser();
  const organisationId = await currentOrganisationIdFor(user.id);
  if (!organisationId || !(await isAdminOfOrganisation(user, organisationId))) {
    return { error: "Only this workspace's owners and admins can change what a member sees." };
  }
  const [membership, type] = await Promise.all([
    prisma.membership.findUnique({
      where: { organisationId_userId: { organisationId, userId } },
      select: { id: true, role: true, hiddenTypeIds: true },
    }),
    prisma.issueType.findFirst({ where: { id: typeId, organisationId }, select: { id: true } }),
  ]);
  if (!membership) return { error: "They aren't a member of this workspace." };
  if (!type) return { error: "That type isn't one of this workspace's." };
  if (isOrganisationAdmin(membership.role)) return { error: "Owners and admins always see every type." };
  const hidden = new Set(membership.hiddenTypeIds);
  if (allowed) hidden.delete(typeId);
  else hidden.add(typeId);
  await prisma.membership.update({ where: { id: membership.id }, data: { hiddenTypeIds: [...hidden] } });
  revalidatePath("/[org]/settings/team", "page");
  return { ok: true };
}
