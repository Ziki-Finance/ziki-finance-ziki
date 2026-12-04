import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { claimClock, type ClaimPhase } from "@/lib/claim-clock";
import { refreshIssueClaims } from "@/lib/agent-api/claims";

type Db = PrismaClient | Prisma.TransactionClient;

/** How an agent got an issue: assigned by a person, or claimed (#claims; filing an already-vetted idea too). */
export type HoldVia = "assigned" | "claim";

/** One live claim on an issue (#claims): who, for whom, how, and where it is on its clocks. */
export type ClaimHold = {
  id: string;
  agentId: string;
  agentName: string;
  agentUsername: string;
  personName: string;
  /** The person the agent works for. */
  personId: string;
  personImage: string | null;
  via: HoldVia;
  /** Who handed it out, when a person did. */
  dispatcherName: string | null;
  /** `requested` while it waits in the claim window, `active` once it holds the issue. */
  status: "requested" | "active";
  phase: ClaimPhase;
  /** When it started holding the issue; null in the window. */
  claimedAt: Date | null;
  createdAt: Date;
  windowEndsAt: Date | null;
  /** When its clocks started: it began holding the issue, or its delivered work was sent back. */
  clockStartedAt: Date | null;
  warnAt: Date | null;
  reopenAt: Date | null;
  expireAt: Date | null;
  deliveredAt: Date | null;
  /** The clocks stand still: its owner paused the agent, or it waits on its owner (#606). */
  frozen: boolean;
  waitingOnOwner: boolean;
  agentPaused: boolean;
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
 * Every live claim on the issue (#claims), newest first, each with its clock:
 * the agents waiting in its claim window, or holding it. Empty when nobody has
 * it. A closed window or a clock past a milestone is caught up first, so this
 * never shows a stale window.
 */
export async function currentHolds(bugId: string, db: Db = prisma, now = new Date()): Promise<ClaimHold[]> {
  if (db === prisma) await refreshIssueClaims(bugId, now);
  const claims = await db.issueClaim.findMany({
    where: { bugId, releasedAt: null, status: { in: ["requested", "active"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      status: true,
      claimedAt: true,
      createdAt: true,
      windowEndsAt: true,
      clockStartedAt: true,
      deliveredAt: true,
      waitingOnOwnerSince: true,
      agent: { select: { id: true, name: true, username: true, pausedAt: true } },
      beneficiary: { select: { id: true, name: true, image: true } },
      dispatcher: { select: { name: true } },
    },
  });
  return claims.map((claim) => {
    const clock = claimClock({ ...claim, pausedAt: claim.agent.pausedAt }, now);
    return {
      id: claim.id,
      agentId: claim.agent.id,
      agentName: claim.agent.name,
      agentUsername: claim.agent.username,
      personName: claim.beneficiary.name,
      personId: claim.beneficiary.id,
      personImage: claim.beneficiary.image,
      via: claim.dispatcher ? "assigned" : "claim",
      dispatcherName: claim.dispatcher?.name ?? null,
      status: claim.status === "requested" ? "requested" : "active",
      phase: clock.phase,
      claimedAt: claim.claimedAt,
      createdAt: claim.createdAt,
      windowEndsAt: clock.windowEndsAt,
      clockStartedAt: claim.clockStartedAt,
      warnAt: clock.warnAt,
      reopenAt: clock.reopenAt,
      expireAt: clock.expireAt,
      deliveredAt: claim.deliveredAt,
      frozen: clock.frozen,
      waitingOnOwner: Boolean(claim.waitingOnOwnerSince),
      agentPaused: Boolean(claim.agent.pausedAt),
    } satisfies ClaimHold;
  });
}
