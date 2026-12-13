"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { publishWebEvent } from "@/lib/agent-api/web-events";
import { requireUser } from "@/lib/auth-helpers";
import { categoryViewerFor } from "@/lib/category-access";
import { triageSchema, triageTicket, type TriageInput } from "@/lib/issue-triage";
import { canContributeToProject } from "@/lib/project-permissions";
import { revalidateIssue } from "@/lib/revalidate-issue";

/** Sets an Open ticket's type, priority, severity and domain, from its Triage card. Anyone who can work in the project may. */
export async function triageAction(bugId: string, input: TriageInput): Promise<{ ok?: true; error?: string }> {
  const user = await requireUser();
  const parsed = triageSchema.safeParse(input);
  if (!parsed.success) return { error: "Choose a type, a priority and a severity." };
  const bug = await prisma.bug.findFirst({ where: { id: bugId, isDeleted: false }, select: { id: true, organisationId: true, projectId: true } });
  if (!bug) return { error: "This ticket no longer exists or was deleted." };
  if (!(await canContributeToProject(user, bug.projectId, bug.organisationId))) return { error: "You must be a member of this project to triage." };
  const viewer = await categoryViewerFor(user, bug.organisationId);

  const result = await prisma.$transaction(async (tx) => {
    const set = await triageTicket(tx, bug, { userId: user.id, agentId: null }, viewer, parsed.data);
    if (set.ok) {
      await publishWebEvent(tx, {
        bugId, type: "issue.triaged", actorUserId: user.id,
        payload: { typeId: set.typeId, type: set.typeName, priority: parsed.data.priority, severity: parsed.data.severity, domain: parsed.data.domain ?? null },
      });
    }
    return set;
  });
  if (!result.ok) return { error: result.message };
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
  return { ok: true };
}
