import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { requireLevel } from "@/lib/agents/levels";
import { isConfirmed } from "@/lib/agent-api/confirmations";
import { liveHoldWhere } from "@/lib/issue-holders";

/**
 * The dispatcher's read side. Nothing here hands work out: an owner or admin
 * assigns an issue, which gives it a holder. This reports what is waiting.
 */

/**
 * A ready issue: open, confirmed, and with no active claim.
 */
export type ReadyIssue = {
  id: string;
  number: number;
  title: string;
  projectId: string;
  priority: number | null;
  assigneeId: string | null;
  createdAt: Date;
};

export const MAX_READY_ISSUES_LIMIT = 500;

/**
 * Scan for ready issues in a project.
 */
export async function findReadyIssues(
  agent: AgentContext,
  projectId: string,
  limit = 50,
): Promise<ReadyIssue[]> {
  requireLevel(agent, "manager");

  const safeLimit = Number.isFinite(limit) && limit > 0
    ? Math.min(Math.floor(limit), MAX_READY_ISSUES_LIMIT)
    : 50;

  const ready: ReadyIssue[] = [];
  let cursor: string | undefined;
  while (ready.length < safeLimit) {
    const issues = await prisma.bug.findMany({
      where: {
        organisationId: agent.organisationId,
        projectId,
        ...PRODUCT_TRACK,
        isDeleted: false,
        substatus: "open",
        claims: { none: liveHoldWhere() },
      },
      select: {
        id: true,
        number: true,
        title: true,
        projectId: true,
        priority: true,
        assigneeId: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 50,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    // Filter to only confirmed issues
    for (let offset = 0; offset < issues.length && ready.length < safeLimit; offset += 10) {
      const confirmed = await Promise.all(
        issues.slice(offset, offset + 10).map(async (issue) => ({
          ...issue,
          confirmed: await isConfirmed(issue.id),
        }))
      );
      ready.push(...confirmed.filter((issue) => issue.confirmed));
    }
    if (issues.length < 50) break;
    cursor = issues[issues.length - 1].id;
  }

  return ready.slice(0, safeLimit);
}

/**
 * Get dispatcher metrics for a project.
 */
export async function getDispatcherMetrics(
  agent: AgentContext,
  projectId: string
): Promise<{
  readyIssues: number;
  activeClaims: number;
}> {
  requireLevel(agent, "manager");

  const [readyCount, activeClaims] = await Promise.all([
    findReadyIssues(agent, projectId, 100).then((issues) => issues.length),
    prisma.issueClaim.count({
      where: {
        bug: { organisationId: agent.organisationId, projectId },
        status: "active",
        releasedAt: null,
      },
    }),
  ]);

  return {
    readyIssues: readyCount,
    activeClaims,
  };
}
