"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import { parseWorkSettings, workSettingsData } from "@/lib/agents/work-mode";

export type WorkLimitsActionResult = { ok: true } | { ok: false; error: string; field?: string };

/**
 * The owner changes their agent's work limits (#agent-work-mode).
 * Only the owner: the caps limit what is spent on their behalf.
 */
export async function setAgentWorkLimitsAction(
  _previous: WorkLimitsActionResult | undefined,
  formData: FormData,
): Promise<WorkLimitsActionResult> {
  const user = await requireUser();
  const agentId = String(formData.get("agentId") ?? "");
  const agent = await prisma.agent.findFirst({
    where: { id: agentId, ownerUserId: user.id, revokedAt: null },
    select: { id: true, username: true, activations: { where: { deactivatedAt: null }, select: { organisationId: true }, take: 1 } },
  });
  if (!agent) return { ok: false, error: "Only its owner can change this agent's work limits." };
  const parsed = parseWorkSettings(formData);
  if (!parsed.ok) return parsed;
  await prisma.agent.update({ where: { id: agent.id }, data: workSettingsData(parsed.settings) });
  const organisationId = agent.activations[0]?.organisationId;
  if (organisationId) {
    await audit({ agentId: agent.id, organisationId }, "agent.work_mode_set", `agent:${agent.id}`, { ...parsed.settings }, { actorUserId: user.id });
  }
  revalidatePath(`/agent/${agent.username}/edit/work-mode`);
  return { ok: true };
}
