"use server";

import { revalidatePath } from "next/cache";
import type { TicketGrouping } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { revalidateIssue } from "@/lib/revalidate-issue";
import { organisationAccessFor } from "@/lib/organisation-access";
import { canEditTicket } from "@/lib/ticket-editing";
import { categoryViewerFor } from "@/lib/category-access";
import { changeFamily, familyVisibility } from "@/lib/ticket-parents";

export type ParentActionResult = { ok?: true; error?: string };

/** #1501: whoever can edit the ticket can move it and name it, as on the ticket page. */
async function editableTicket(bugId: string) {
  const user = await requireUser();
  const bug = await prisma.bug.findFirst({ where: { id: bugId, isDeleted: false }, select: { id: true, organisationId: true, reporterId: true } });
  if (!bug) return { error: "This ticket no longer exists or was deleted." } as const;
  const access = await organisationAccessFor(user.id, bug.organisationId, user.role);
  const allowed = canEditTicket({ actorId: user.id, actorRole: user.role, membershipRole: access.membershipRole, reporterId: bug.reporterId });
  if (!allowed) return { error: "Only people who can edit this ticket can change where it belongs." } as const;
  const visible = familyVisibility(bug.organisationId, await categoryViewerFor(user, bug.organisationId));
  return { user, bug, visible } as const;
}

function refresh() {
  revalidatePath("/[org]/[project]", "layout");
  revalidateIssue();
}

/** Put the ticket under another (`parentRef`: #12 or an id), or take it out from under its parent (null). */
export async function setParentAction(bugId: string, parentRef: string | null): Promise<ParentActionResult> {
  const gate = await editableTicket(bugId);
  if ("error" in gate) return { error: gate.error };
  const result = await changeFamily(gate.bug.organisationId, bugId, gate.user.id, gate.visible, { parent: parentRef });
  if (!result.ok) return { error: result.message };
  refresh();
  return { ok: true };
}

/** Name the ticket a Feature or an Epic, or neither. */
export async function setGroupingAction(bugId: string, grouping: TicketGrouping | null): Promise<ParentActionResult> {
  const gate = await editableTicket(bugId);
  if ("error" in gate) return { error: gate.error };
  const result = await changeFamily(gate.bug.organisationId, bugId, gate.user.id, gate.visible, { grouping });
  if (!result.ok) return { error: result.message };
  refresh();
  return { ok: true };
}
