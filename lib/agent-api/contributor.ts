import { PRODUCT_TRACK, trackFilter } from "@/lib/marketing/track";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { requireLevel } from "@/lib/agents/levels";
import { liveHoldWhere } from "@/lib/issue-holders";
import type { Substatus, WorkTrack } from "@prisma/client";

export type ClaimableIssue = {
  id: string;
  number: number;
  title: string;
  projectId: string;
  priority: number | null;
  createdAt: Date;
  /** Open, or merged_broken: force-merged and judged faulty (#force-merge). */
  substatus: Substatus;
};

/**
 * Scan for unassigned issues that are ready to be worked on.
 *
 * Ordered oldest first, so older issues are picked up first. An issue whose
 * earlier claims were released is free again. Open is ready (#one-ticket): there is no confirmation step.
 */
export async function findClaimableIssues(
  agent: AgentContext,
  projectId: string,
  track: WorkTrack = "product",
): Promise<ClaimableIssue[]> {
  requireLevel(agent, "working");

  if (track === "marketing") {
    // Marketing issues are ready as soon as they are open.
    return prisma.bug.findMany({
      where: {
        organisationId: agent.organisationId,
        projectId,
        ...trackFilter(track),
        status: "open",
        substatus: "open",
        claims: { none: liveHoldWhere() },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        number: true,
        title: true,
        projectId: true,
        priority: true,
        createdAt: true,
        substatus: true,
      },
    });
  }

  return prisma.bug.findMany({
    where: {
      // Open, or Live · Broken: force-merged and judged faulty, waiting for a fix (#force-merge).
      OR: [{ status: "open", substatus: "open" }, { status: "resolved", substatus: "merged_broken" }],
      isDeleted: false,
      organisationId: agent.organisationId,
      projectId,
      ...PRODUCT_TRACK,
      // Nothing holds it (liveHoldWhere); a stale assignee does not (#stale-assignee).
      claims: { none: liveHoldWhere() },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      number: true,
      title: true,
      projectId: true,
      priority: true,
      createdAt: true,
      substatus: true,
    },
  });
}
