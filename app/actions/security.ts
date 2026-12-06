"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { currentOrganisationAccess } from "@/lib/organisation-access";

/**
 * Security findings (#security-findings): clearing an agent for security work is a decision only a workspace
 * owner or admin makes. (People are allowed security work on their member page, #category-access.)
 */

export type SecurityActionResult = { ok?: boolean; error?: string };

const NOT_ALLOWED = "Only this workspace's owners and admins can do that.";

/** Lets an agent active in this organisation read its private findings, or takes that away. */
export async function setAgentSecurityClearanceAction(agentId: string, cleared: boolean): Promise<SecurityActionResult> {
  const user = await requireUser();
  const access = await currentOrganisationAccess(user.id, user.role);
  if (!access.organisationId || !access.admin) return { error: NOT_ALLOWED };
  const activation = await prisma.agentActivation.findUnique({
    where: { agentId_organisationId: { agentId, organisationId: access.organisationId } },
    select: { id: true, deactivatedAt: true, agent: { select: { revokedAt: true } } },
  });
  if (!activation || activation.deactivatedAt || activation.agent.revokedAt) return { error: "That agent is not active in this organisation." };
  await prisma.agentActivation.update({ where: { id: activation.id }, data: { securityCleared: cleared } });
  revalidatePath("/security");
  return { ok: true };
}
