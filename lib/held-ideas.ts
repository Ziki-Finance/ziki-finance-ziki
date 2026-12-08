import type { HumanApprovalKind, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { workflowFor } from "@/lib/workflow";
import { humanApprovalLabel } from "@/lib/human-approval-defaults";
import { ticketPath, refOf } from "@/lib/project-paths";

/** One ticket held for human approval (#human-approval-gate), as the Overview's Human Review tab lists it. */
export type HeldIdea = {
  id: string;
  number: number;
  title: string;
  kind: HumanApprovalKind;
  label: string;
  reason: string | null;
  approvals: number;
  rejections: number;
  needed: number;
  href: string;
  projectId: string;
  /** The viewer's own decision so far, if any. */
  myDecision: "approved" | "rejected" | null;
};

/**
 * Every Feedback ticket in `where` (a project, or an organisation's projects) that needs human approval and doesn't
 * have enough approvals yet: held, whatever its kind. Oldest first, so the longest wait leads. A rejection keeps a
 * ticket held, so rejected ones stay listed until enough people approve or it is closed another way.
 */
export async function listHeldIdeas(where: Prisma.BugWhereInput, viewerId: string | null): Promise<HeldIdea[]> {
  const rows = await prisma.bug.findMany({
    // #jev-review: a ticket Jev judged is approved through review, not through the older human approval gate.
    where: { ...where, isDeleted: false, status: "feedback", humanApprovalKind: { not: null }, jevEvaluatedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200,
    select: {
      id: true, number: true, title: true, projectId: true, humanApprovalKind: true, humanApprovalReason: true,
      humanApprovals: { select: { userId: true, decision: true } },
      project: { select: { slug: true, organisation: { select: { slug: true } } } },
    },
  });
  const needed = await approvalsNeededFor(rows.map((row) => row.projectId));
  return rows.flatMap((row) => {
    const kind = row.humanApprovalKind;
    if (!kind) return [];
    const approvals = row.humanApprovals.filter((entry) => entry.decision === "approved").length;
    const count = needed.get(row.projectId) ?? 1;
    if (approvals >= count) return [];
    const mine = row.humanApprovals.find((entry) => entry.userId === viewerId)?.decision ?? null;
    return [{
      id: row.id,
      number: row.number,
      title: row.title,
      kind,
      label: humanApprovalLabel(kind),
      reason: row.humanApprovalReason,
      approvals,
      rejections: row.humanApprovals.length - approvals,
      needed: count,
      href: ticketPath(refOf(row.project), row.number),
      projectId: row.projectId,
      myDecision: mine,
    }];
  });
}

/** Tickets that need human approval first (#human-approval-gate), so a held one plainly blocks the list. */
export const HELD_FIRST: Prisma.BugOrderByWithRelationInput = { humanApprovalKind: { sort: "asc", nulls: "last" } };

/** What a list selects to tell whether each ticket is held: its kind and its approvals so far. */
export const HELD_SELECT = {
  humanApprovalKind: true,
  _count: { select: { humanApprovals: { where: { decision: "approved" } } } },
} satisfies Prisma.BugSelect;

/** Each project's human approvals count, for the projects a list's tickets are in. */
export async function approvalsNeededFor(projectIds: Iterable<string>): Promise<Map<string, number>> {
  const needed = new Map<string, number>();
  for (const projectId of new Set(projectIds)) {
    needed.set(projectId, await workflowFor(projectId).then((workflow) => workflow.humanApprovalsNeeded).catch(() => 1));
  }
  return needed;
}

/** The kind a ticket is held for, or null when it needs no approval or already has enough. */
export function heldKindOf(
  row: { projectId: string; humanApprovalKind: HumanApprovalKind | null; _count: { humanApprovals: number } },
  needed: Map<string, number>,
): HumanApprovalKind | null {
  if (!row.humanApprovalKind) return null;
  return row._count.humanApprovals >= (needed.get(row.projectId) ?? 1) ? null : row.humanApprovalKind;
}
