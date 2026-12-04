"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { prisma } from "@/lib/prisma";
import { invalidateAllWorkflows } from "@/lib/workflow";
import { convertReadyIdeas } from "@/lib/projects/ready-ideas";
import { WORKFLOW_GATES, gateFromForm, workflowGatesSchema } from "@/lib/workflow-config";

export type OrganisationWorkflowResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const GUIDELINES_MAX = 8000;

/**
 * Save an organisation's workflow gates and human-approval guidelines (#workflow-gates): what its projects follow
 * when they don't set their own. Owners and admins (and the site super admin) only.
 */
export async function updateOrganisationWorkflowAction(
  _previous: OrganisationWorkflowResult | undefined,
  formData: FormData,
): Promise<OrganisationWorkflowResult> {
  const user = await requireUser();
  const organisationId = String(formData.get("organisationId") ?? "");
  if (!organisationId || !(await isAdminOfOrganisation(user, organisationId))) {
    return { ok: false, error: "Only organisation owners and admins can change workflow settings." };
  }

  const parsed = workflowGatesSchema.safeParse(
    Object.fromEntries(WORKFLOW_GATES.map((gate) => [gate, gateFromForm(formData, gate)])),
  );
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = typeof issue.path[0] === "string" ? issue.path[0] : "";
      if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
    }
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the workflow settings.", fieldErrors };
  }
  const guidelines = String(formData.get("humanApprovalGuidelines") ?? "").trim();
  if (guidelines.length > GUIDELINES_MAX) {
    return {
      ok: false,
      error: "Human approval guidelines must be 8,000 characters or fewer.",
      fieldErrors: { humanApprovalGuidelines: "Human approval guidelines must be 8,000 characters or fewer." },
    };
  }

  try {
    await prisma.organisation.update({
      where: { id: organisationId },
      data: {
        defaultIdeaThreshold: parsed.data.ideaThreshold,
        defaultIdeaApprovalsNeeded: parsed.data.ideaApprovalsNeeded,
        defaultConfirmationsNeeded: parsed.data.confirmationsNeeded,
        defaultHumanApprovalsNeeded: parsed.data.humanApprovalsNeeded,
        defaultHumanApprovalGuidelines: guidelines || null,
      },
    });
  } catch {
    return { ok: false, error: "Couldn't save the workflow settings. Try again." };
  }
  // Every project that follows these picks them up now, here; other instances within the cache's TTL.
  invalidateAllWorkflows();
  await convertReadyIdeas({ organisationId }).catch(() => 0);
  revalidatePath("/", "layout");
  return { ok: true };
}
