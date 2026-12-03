import { prisma } from "@/lib/prisma";
import { isDeliveryOverdue } from "@/lib/claim-deadline";
import { workflowFor } from "@/lib/workflow";

/**
 * What makes an issue's hold stale (#reclaim): work not delivered by its
 * deadline or gone silent past the heartbeat window, with no pull request linked.
 */
export type StaleHold = { claimId: string; kind: "overdue" | "silent" };

export async function staleHold(bugId: string, now = new Date()): Promise<StaleHold | null> {
  const claim = await prisma.issueClaim.findFirst({
    where: { bugId, releasedAt: null, status: "active" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true, claimedAt: true, lastHeartbeatAt: true, deliverBy: true, waitingOnOwnerSince: true,
      agent: { select: { pausedAt: true } },
      bug: { select: { projectId: true, pullRequestUrl: true, status: true } },
    },
  });
  if (!claim) return null;
  const workflow = await workflowFor(claim.bug.projectId);
  if (claim.bug.status !== "in_progress" || claim.bug.pullRequestUrl || claim.waitingOnOwnerSince || claim.agent.pausedAt) return null;
  if (isDeliveryOverdue(claim.deliverBy, now)) return { claimId: claim.id, kind: "overdue" };
  const lastSeen = claim.lastHeartbeatAt ?? claim.claimedAt;
  if (lastSeen && lastSeen.getTime() < now.getTime() - workflow.heartbeatMinutes * 60_000) return { claimId: claim.id, kind: "silent" };
  return null;
}
