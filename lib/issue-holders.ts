import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { workflowFor } from "@/lib/workflow";

type Db = PrismaClient | Prisma.TransactionClient;

/** How an agent got an issue: assigned by a person, or taken (handing in work, or filing an already-vetted idea). */
export type HoldVia = "assigned" | "claim";

/** The agent that has the issue, from its claim: who, for whom, how and when. */
export type IssueHold = {
  id: string;
  agentName: string;
  personName: string;
  /** The person the agent works for, as the issue's assignee. */
  personId: string;
  personImage: string | null;
  via: HoldVia;
  /** Who handed it out, when a person did. */
  dispatcherName: string | null;
  status: "active";
  claimedAt: Date | null;
  deliverBy: Date | null;
  /** Earliest heartbeat or delivery deadline that can release an undelivered claim. */
  releaseAt: Date | null;
  /** Heartbeat and delivery clocks pause while the agent waits for its owner. */
  waitingOnOwner: boolean;
  /** A linked pull request is in review; heartbeat no longer releases the claim. */
  hasPullRequest: boolean;
};

/**
 * What holds an issue (#stale-assignee): an active claim. Nothing else does: an
 * assignee without one is stale. The work feed, the assign action and the issue
 * page's People box all use this one rule, `liveHoldWhere` for a query and
 * `isLiveHold` for a claim already read.
 */
export function liveHoldWhere(): Prisma.IssueClaimWhereInput {
  return { releasedAt: null, status: "active" };
}

/** `liveHoldWhere` for one claim already read. */
export function isLiveHold(claim: { status: string; releasedAt?: Date | null }): boolean {
  return !claim.releasedAt && claim.status === "active";
}

/** The claim that holds the issue now (`liveHoldWhere`), or null when nothing does. */
export async function liveHold(
  bug: { id: string },
  db: Db = prisma,
): Promise<{ id: string; status: string; beneficiaryUserId: string } | null> {
  return db.issueClaim.findFirst({
    where: { bugId: bug.id, ...liveHoldWhere() },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, status: true, beneficiaryUserId: true },
  });
}

/**
 * The assignee to show on an issue: none on an Open issue that nothing holds
 * (`liveHold`), since that assignment is stale (#stale-assignee).
 */
export function shownAssignee<T>(status: string, assignee: T | null, held: boolean): T | null {
  return status === "open" && !held ? null : assignee;
}

/**
 * Who has the issue now: its newest active claim, or null. The claim is the
 * record of who has the work (`IssueClaim`); a dispatcher means someone
 * assigned it.
 */
export async function currentHold(bugId: string, db: Db = prisma): Promise<IssueHold | null> {
  const claim = await db.issueClaim.findFirst({
    where: { bugId, ...liveHoldWhere() },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      claimedAt: true,
      lastHeartbeatAt: true,
      deliverBy: true,
      waitingOnOwnerSince: true,
      agent: { select: { name: true } },
      beneficiary: { select: { id: true, name: true, image: true } },
      dispatcher: { select: { name: true } },
      bug: { select: { projectId: true, pullRequestUrl: true } },
    },
  });
  if (!claim) return null;
  const lastHeartbeat = claim.lastHeartbeatAt ?? claim.claimedAt;
  const { heartbeatMinutes } = await workflowFor(claim.bug.projectId, db);
  const heartbeatDeadline = lastHeartbeat
    ? new Date(lastHeartbeat.getTime() + heartbeatMinutes * 60_000)
    : null;
  const deadlines = [heartbeatDeadline, claim.deliverBy].filter((date): date is Date => date !== null);
  const releaseAt = deadlines.length
    ? new Date(Math.min(...deadlines.map((date) => date.getTime())))
    : null;
  return {
    id: claim.id,
    agentName: claim.agent.name,
    personName: claim.beneficiary.name,
    personId: claim.beneficiary.id,
    personImage: claim.beneficiary.image,
    via: claim.dispatcher ? "assigned" : "claim",
    dispatcherName: claim.dispatcher?.name ?? null,
    status: "active",
    claimedAt: claim.claimedAt,
    deliverBy: claim.deliverBy,
    releaseAt,
    waitingOnOwner: Boolean(claim.waitingOnOwnerSince),
    hasPullRequest: Boolean(claim.bug.pullRequestUrl),
  };
}
