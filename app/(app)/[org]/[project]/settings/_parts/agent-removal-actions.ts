"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { removeAgentFromOrganisation, removeAgentFromProject, removeOwnerFromOrganisation } from "@/lib/agents/agent-removal";

export type AgentRemovalScope = "project" | "organisation" | "owner";
export type AgentRemovalActionResult = { ok: true } | { error: string };

/**
 * The ⋯ menu on Settings → Agents (#agent-removal): remove an agent from this project or the organisation, or its
 * owner and all their agents from the organisation. Organisation admins only; lib/agents/agent-removal.ts checks.
 */
export async function removeAgentAction(
  scope: AgentRemovalScope,
  input: { agentId: string; projectId: string; organisationId: string },
): Promise<AgentRemovalActionResult> {
  const user = await requireUser();
  const agentId = String(input.agentId ?? "").trim();
  if (!agentId) return { error: "That agent doesn't exist." };
  const result =
    scope === "project"
      ? await removeAgentFromProject(user, { agentId, projectId: String(input.projectId ?? "") })
      : scope === "organisation"
        ? await removeAgentFromOrganisation(user, { agentId, organisationId: String(input.organisationId ?? "") })
        : await removeOwnerFromOrganisation(user, { agentId, organisationId: String(input.organisationId ?? "") });
  if (!result.ok) return { error: result.error };
  revalidatePath("/[org]/[project]/settings", "layout");
  return { ok: true };
}
