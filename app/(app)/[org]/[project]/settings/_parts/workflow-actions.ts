"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth-helpers";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { currentOrganisationIdFor, NO_ORGANISATION_MESSAGE } from "@/lib/organisation-context";
import { prisma } from "@/lib/prisma";
import { invalidateWorkflow } from "@/lib/workflow";
import { convertReadyIdeas } from "@/lib/projects/ready-ideas";
import {
  DEFAULT_PROJECT_WORKFLOW,
  WORKFLOW_GATES,
  gateFromForm,
  workflowGatesSchema,
  workflowSettingsSchema,
  workflowValues,
} from "@/lib/workflow-config";

export type WorkflowActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const NUMERIC_FIELDS = [
  "verdictsNeeded",
  "abandonCheckMinutes",
  "abandonThreshold",
  "closeThreshold",
  "managerVoteWeight",
  "acceptThreshold",
  "humanApprovalsNeeded",
] as const;

async function projectSettingsAccess(slug: string) {
  const user = await requireUser();
  const organisationId = await currentOrganisationIdFor(user.id);
  if (!organisationId) return { ok: false as const, error: NO_ORGANISATION_MESSAGE };
  if (!(await isAdminOfOrganisation(user, organisationId))) {
    return { ok: false as const, error: "Only organisation owners and admins can change workflow settings." };
  }
  const project = await prisma.project.findFirst({
    where: { organisationId, slug },
    select: { id: true, slug: true, workflow: true },
  });
  if (!project) return { ok: false as const, error: "Project not found." };
  return { ok: true as const, user, organisationId, project };
}

/**
 * Save one project's workflow dials (#595) and gates (#workflow-gates: each the project's own number, 0 for off, or
 * null to follow the organisation). Organisation owners/admins only.
 */
export async function updateProjectWorkflowAction(
  _previous: WorkflowActionResult | undefined,
  formData: FormData,
): Promise<WorkflowActionResult> {
  const slug = String(formData.get("slug") ?? "").trim();
  const access = await projectSettingsAccess(slug);
  if (!access.ok) return access;

  const raw: Record<string, unknown> = {
    autoMerge: formData.get("autoMerge") === "on",
    governance: formData.get("governance"),
  };
  for (const field of NUMERIC_FIELDS) {
    const rawValue = formData.get(field);
    // #human-approval-gate: an empty count follows the organisation's (null).
    raw[field] = field === "humanApprovalsNeeded" && !String(rawValue ?? "").trim() ? null : Number(rawValue);
  }
  const rawGates = Object.fromEntries(WORKFLOW_GATES.map((gate) => [gate, gateFromForm(formData, gate)]));

  const parsed = workflowSettingsSchema.safeParse(raw);
  const parsedGates = workflowGatesSchema.safeParse(rawGates);
  if (!parsed.success || !parsedGates.success) {
    const issues = [...(parsedGates.error?.issues ?? []), ...(parsed.error?.issues ?? [])];
    const fieldErrors: Record<string, string> = {};
    for (const issue of issues) {
      const field = typeof issue.path[0] === "string" ? issue.path[0] : "";
      if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
    }
    return {
      ok: false,
      error: issues[0]?.message ?? "Check the workflow settings.",
      fieldErrors,
    };
  }

  // The stored values: the human approvals count as the project set it (null follows the organisation).
  const current = { ...workflowValues(access.project.workflow), humanApprovalsNeeded: access.project.workflow?.humanApprovalsNeeded ?? null };
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of [...NUMERIC_FIELDS, "autoMerge", "governance"] as const) {
    if (current[field] !== parsed.data[field]) {
      changes[field] = { from: current[field], to: parsed.data[field] };
    }
  }
  // The gates as stored: null is "the organisation's", not a default number. A project with no row works by the
  // defaults (lib/workflow.ts); a gate the form left out stays as it is.
  for (const gate of WORKFLOW_GATES) {
    const to = parsedGates.data[gate];
    if (to === undefined) continue;
    const from = access.project.workflow ? (access.project.workflow[gate] ?? null) : DEFAULT_PROJECT_WORKFLOW[gate];
    if (from !== to) changes[gate] = { from, to };
  }
  const data = { ...parsed.data, ...parsedGates.data };

  if (Object.keys(changes).length > 0) {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.projectWorkflow.upsert({
          where: { projectId: access.project.id },
          update: data,
          create: { projectId: access.project.id, ...data },
        });
        await tx.projectAuditEvent.create({
          data: {
            organisationId: access.organisationId,
            projectId: access.project.id,
            actorUserId: access.user.id,
            action: "workflow.updated",
            changes: changes as Prisma.InputJsonValue,
          },
        });
      });
    } catch {
      // The transaction rolled back: the old settings still apply.
      return { ok: false, error: "Couldn't save the workflow settings. Try again." };
    }
    invalidateWorkflow(access.project.id);
    // A gate lowered or turned off can leave ideas with nothing left to wait for.
    await convertReadyIdeas({ projectId: access.project.id }).catch(() => 0);
  }

  revalidatePath("/[org]/[project]/settings", "layout");
  return { ok: true };
}
