"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { organisationAccessFor } from "@/lib/organisation-access";
import { revalidateIssue } from "@/lib/revalidate-issue";
import { linkBlocker, unlinkBlocker, type BlockerIssue } from "@/lib/issue-blockers-server";

export type IssueBlockerActionResult = { ok?: true; error?: string };
export type IssueBlockerCandidate = BlockerIssue;

const FORBIDDEN = "Only an owner or admin of this organization can change issue blockers.";

/** The signed-in owner or admin of the issue's organisation, or why not. */
async function requireOrgAdmin(bugId: string) {
  const user = await requireUser();
  const bug = await prisma.bug.findFirst({ where: { id: bugId, isDeleted: false }, select: { organisationId: true } });
  if (!bug) return { error: "This issue no longer exists or was deleted." } as const;
  const access = await organisationAccessFor(user.id, bug.organisationId, user.role);
  return access.admin ? ({ user, organisationId: bug.organisationId } as const) : ({ error: FORBIDDEN } as const);
}

function revalidate() {
  revalidateIssue();
  revalidatePath("/[org]/[project]", "layout");
}

/** Link an issue, in any project of the organisation, as a prerequisite for this one (#1629). */
export async function addIssueBlockerAction(blockedBugId: string, blockerRef: string): Promise<IssueBlockerActionResult> {
  const gate = await requireOrgAdmin(blockedBugId);
  if ("error" in gate) return { error: gate.error };
  const result = await linkBlocker(gate.organisationId, blockedBugId, blockerRef, gate.user.id);
  if (!result.ok) return { error: result.message };
  revalidate();
  return { ok: true };
}

/** Remove a prerequisite link from either issue's page. */
export async function removeIssueBlockerAction(blockedBugId: string, blockerBugId: string): Promise<IssueBlockerActionResult> {
  const gate = await requireOrgAdmin(blockedBugId);
  if ("error" in gate) return { error: gate.error };
  const result = await unlinkBlocker(gate.organisationId, blockedBugId, blockerBugId, gate.user.id);
  if (!result.ok) return { error: result.message };
  revalidate();
  return { ok: true };
}
