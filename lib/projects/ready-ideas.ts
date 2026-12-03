import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { convertReadyIdea } from "@/lib/agent-api/idea-verdicts";
import { workflowFor } from "@/lib/workflow";

/**
 * Projects whose ideas wait for no votes: Solo ones (#solo), and those with no idea vote gate (#workflow-gates: an
 * idea threshold of 0, their own or, when they don't set one, their organisation's, whose unset default is 0).
 */
const NO_VOTE_GATE: Prisma.ProjectWhereInput = {
  OR: [
    { solo: true },
    { workflow: { ideaThreshold: 0 } },
    { workflow: { ideaThreshold: null }, organisation: { OR: [{ defaultIdeaThreshold: null }, { defaultIdeaThreshold: 0 }] } },
  ],
};

/**
 * Turns the open ideas that have nothing left to wait for into issues (`convertReadyIdea`): when an idea is filed,
 * when a human approval comes in, when a project or organisation changes its gates, and in the cron sweep as a
 * catch-up. Ideas still short of their human approvals are skipped before any transaction. Each conversion has its
 * own transaction, so one that fails doesn't hold up the rest. Returns how many became issues.
 */
export async function convertReadyIdeas(
  scope: { projectId?: string; organisationId?: string; ideaId?: string } = {},
  limit = 500,
): Promise<number> {
  const ideas = await prisma.idea.findMany({
    where: {
      ...(scope.ideaId ? { id: scope.ideaId } : {}),
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(scope.organisationId ? { organisationId: scope.organisationId } : {}),
      status: "open",
      isDeleted: false,
      project: NO_VOTE_GATE,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit,
    select: {
      id: true,
      organisationId: true,
      projectId: true,
      requiresHumanApproval: true,
      humanApprovals: { where: { decision: "approved" }, select: { userId: true } },
    },
  });
  let converted = 0;
  for (const idea of ideas) {
    const workflow = await workflowFor(idea.projectId);
    const needed = Math.max(workflow.ideaApprovalsNeeded, idea.requiresHumanApproval ? workflow.humanApprovalsNeeded : 0);
    if (idea.humanApprovals.length < needed) continue;
    try {
      const made = await prisma.$transaction((tx) =>
        convertReadyIdea(tx, { organisationId: idea.organisationId, projectId: idea.projectId }, idea.id),
      );
      if (made) converted += 1;
    } catch (error) {
      logger.warn(`[ready-ideas] idea ${idea.id} was not converted: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return converted;
}
