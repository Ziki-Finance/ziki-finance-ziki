import type { Prisma, WorkTrack } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { workflowFor } from "@/lib/workflow";

export type IdeaAwaitingApproval = {
  id: string;
  number: number;
  title: string;
  track: WorkTrack;
  createdAt: Date;
  requiresHumanApproval: boolean;
  humanApprovalReason: string | null;
  approvals: number;
  needed: number;
  project: { slug: string; name: string; organisation: { slug: string } };
};

const LIMIT = 50;

/**
 * The open ideas waiting on `userId`'s human approval (#human-approval-gate, #workflow-gates), oldest first, for the
 * Inbox. Read live, so an idea leaves the list once this person has approved or rejected it, once it has the approvals
 * it needs, or once it is no longer open. The same rule as `getHumanApprovalSummary` and `canUserApproveHumanGate`:
 * every idea needs its project's `ideaApprovalsNeeded`, a flagged one at least `humanApprovalsNeeded`; the filer never
 * approves their own; a person approves in the projects they belong to (the organisation's members in all of them).
 */
export async function ideasAwaitingApproval(
  userId: string,
  organisationId: string,
  track: WorkTrack | "all" = "all",
): Promise<IdeaAwaitingApproval[]> {
  const [membership, projectMemberships] = await Promise.all([
    prisma.membership.findUnique({ where: { organisationId_userId: { organisationId, userId } }, select: { userId: true } }),
    prisma.projectMembership.findMany({ where: { userId, project: { organisationId } }, select: { projectId: true } }),
  ]);
  const projects = await prisma.project.findMany({
    where: { organisationId, archivedAt: null, ...(membership ? {} : { id: { in: projectMemberships.map((p) => p.projectId) } }) },
    select: { id: true },
  });

  // Per project: every open idea when each idea needs approvals, else only the flagged ones (when flags need any).
  const scopes: Prisma.IdeaWhereInput[] = [];
  const gates = new Map<string, { ideaApprovalsNeeded: number; humanApprovalsNeeded: number }>();
  for (const project of projects) {
    const { ideaApprovalsNeeded, humanApprovalsNeeded } = await workflowFor(project.id);
    gates.set(project.id, { ideaApprovalsNeeded, humanApprovalsNeeded });
    if (ideaApprovalsNeeded > 0) scopes.push({ projectId: project.id });
    else if (humanApprovalsNeeded > 0) scopes.push({ projectId: project.id, requiresHumanApproval: true });
  }
  if (scopes.length === 0) return [];

  const ideas = await prisma.idea.findMany({
    where: {
      organisationId,
      status: "open",
      isDeleted: false,
      ...(track === "all" ? {} : { track }),
      reporterId: { not: userId },
      humanApprovals: { none: { userId } },
      OR: scopes,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: LIMIT,
    select: {
      id: true,
      number: true,
      title: true,
      track: true,
      createdAt: true,
      projectId: true,
      requiresHumanApproval: true,
      humanApprovalReason: true,
      humanApprovals: { where: { decision: "approved" }, select: { userId: true } },
      project: { select: { slug: true, name: true, organisation: { select: { slug: true } } } },
    },
  });

  const waiting: IdeaAwaitingApproval[] = [];
  for (const { projectId, humanApprovals, ...idea } of ideas) {
    const gate = gates.get(projectId);
    if (!gate) continue;
    const needed = Math.max(gate.ideaApprovalsNeeded, idea.requiresHumanApproval ? gate.humanApprovalsNeeded : 0);
    if (needed === 0 || humanApprovals.length >= needed) continue;
    waiting.push({ ...idea, approvals: humanApprovals.length, needed });
  }
  return waiting;
}

/** How many ideas wait on this person's approval: part of the Inbox's Escalations count. */
export async function countIdeasAwaitingApproval(userId: string, organisationId: string): Promise<number> {
  return (await ideasAwaitingApproval(userId, organisationId)).length;
}
