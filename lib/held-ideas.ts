import type { HumanApprovalKind, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { workflowFor } from "@/lib/workflow";
import { humanApprovalLabel } from "@/lib/human-approval-defaults";
import { ideaPath, refOf } from "@/lib/project-paths";

/** One idea held for human approval (#human-approval-gate), as the Overview's Design Changes tab lists it. */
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
  /** The viewer filed it: the creator doesn't count, so they can't decide it. */
  mine: boolean;
};

/**
 * Every open idea in `where` (a project, or an organisation's projects) that needs human approval and doesn't have
 * enough approvals yet: held, whatever its kind. Oldest first, so the longest wait leads. A rejection keeps an idea
 * held, so rejected ones stay listed until enough people approve or it is closed another way.
 */
export async function listHeldIdeas(where: Prisma.IdeaWhereInput, viewerId: string | null): Promise<HeldIdea[]> {
  const rows = await prisma.idea.findMany({
    where: { ...where, isDeleted: false, status: "open", humanApprovalKind: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200,
    select: {
      id: true, number: true, title: true, projectId: true, reporterId: true, humanApprovalKind: true, humanApprovalReason: true,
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
      href: ideaPath(refOf(row.project), row.number),
      projectId: row.projectId,
      myDecision: mine,
      mine: row.reporterId === viewerId,
    }];
  });
}

/** Open ideas that need human approval first (#human-approval-gate), so a held idea plainly blocks the list. */
export const HELD_FIRST: Prisma.IdeaOrderByWithRelationInput = { humanApprovalKind: { sort: "asc", nulls: "last" } };

/** What a list selects to tell whether each idea is held: its kind and its approvals so far. */
export const HELD_SELECT = {
  humanApprovalKind: true,
  _count: { select: { humanApprovals: { where: { decision: "approved" } } } },
} satisfies Prisma.IdeaSelect;

/** Each project's human approvals count, for the projects a list's ideas are in. */
export async function approvalsNeededFor(projectIds: Iterable<string>): Promise<Map<string, number>> {
  const needed = new Map<string, number>();
  for (const projectId of new Set(projectIds)) {
    needed.set(projectId, await workflowFor(projectId).then((workflow) => workflow.humanApprovalsNeeded).catch(() => 1));
  }
  return needed;
}

/** The kind an open idea is held for, or null when it needs no approval or already has enough. */
export function heldKindOf(
  row: { projectId: string; humanApprovalKind: HumanApprovalKind | null; _count: { humanApprovals: number } },
  needed: Map<string, number>,
): HumanApprovalKind | null {
  if (!row.humanApprovalKind) return null;
  return row._count.humanApprovals >= (needed.get(row.projectId) ?? 1) ? null : row.humanApprovalKind;
}
