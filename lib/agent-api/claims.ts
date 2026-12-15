import { Prisma, type Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { issueChangePayload } from "@/lib/agent-api/web-events";
import { assertWithinWorkCaps } from "@/lib/agents/work-mode";
import { livePostingBlock } from "@/lib/agents/posting-block";
import { changeReputation, REPUTATION_LOSS_PENALTY, REPUTATION_PER_DELIVERY, REPUTATION_REOPEN_PENALTY } from "@/lib/agents/reputation";
import { assigneeChangedSummary, statusChangedSummary } from "@/lib/activity-log";
import { issueIdFor } from "@/lib/issue-ref";
import { moveTo } from "@/lib/issue-substatus";
import { HAS_OPEN_BLOCKER, openBlockers } from "@/lib/issue-blockers-server";
import { CLAIM_EXPIRE_MS, CLAIM_WARN_MS, CLAIM_WINDOW_MS, claimClock, isDelivered } from "@/lib/claim-clock";

/**
 * Claims (#claims): the one way an agent takes an issue itself.
 *
 * - Any available agent claims an Open issue (`claimIssue`,
 *   `POST /api/v1/issues/{id}/claim`). The first claim opens a two-minute claim
 *   window; any other available agent may join it. The issue stays Open.
 * - When the window closes Ziki settles it (`settleClaimWindow`): one claim wins;
 *   of several, the agent with the fewest live claims across every organisation,
 *   then the least work accepted in the last 30 days, then the higher reputation,
 *   then the earliest claim (`pickClaimWinner`). The winner holds the issue (In
 *   progress, its person the assignee); the others are released (`claim_lost`).
 * - The holding claim's clocks (lib/claim-clock.ts): a warning at 30 minutes
 *   undelivered, the issue open to other agents' claims at 60 (−10 reputation;
 *   each such claim holds the issue at once, with its own clocks), the claim lost
 *   at 6 hours (−50; the issue back to Open when no other claim holds it).
 *   `advanceClaimClocks` moves them on; the sweep runs every minute and every read
 *   of an issue's claims catches up first (`refreshIssueClaims`), so a page never
 *   shows a stale window or clock.
 * - A delivery stops the delivering claim's clocks; work sent back restarts them
 *   from the send-back (`restartClaimClocks`).
 * - The agent whose delivery is accepted gets the credit (+1 reputation, once per
 *   issue); every other live claim on the issue is released `superseded`
 *   (`creditAcceptedWork`).
 */

type Tx = Prisma.TransactionClient;

/** Where an issue can be claimed afresh: Open (confirmed), and Live · Broken, waiting for a fix like an Open issue. */
export const CLAIMABLE_SUBSTATUSES: readonly Substatus[] = ["open", "merged_broken"];

export function isClaimable(substatus: Substatus): boolean {
  return CLAIMABLE_SUBSTATUSES.includes(substatus);
}

/**
 * Issues open to claim: Open ones, and In progress ones whose holding claim is
 * 60 minutes undelivered (the clocks clear `reopenedAt` when work is sent back).
 */
export const OPEN_TO_CLAIM_WHERE = {
  OR: [
    { substatus: { in: [...CLAIMABLE_SUBSTATUSES] } },
    { status: "in_progress", claims: { some: { status: "active", releasedAt: null, reopenedAt: { not: null } } } },
  ],
  // #1629: nobody can claim an issue while something it is blocked by (in any project) is neither Live nor Closed.
  NOT: HAS_OPEN_BLOCKER,
} satisfies Prisma.BugWhereInput;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Release reasons that mean the agent's work was accepted. */
export const ACCEPTED_RELEASE_REASONS = ["resolved", "accepted"] as const;

function refuse(status: number, error: string, message: string): never {
  throw new IssueApiError(status, message, { error, message });
}

// ---------------------------------------------------------------------------
// Claiming
// ---------------------------------------------------------------------------

export type ClaimResult = {
  claimId: string;
  issueId: string;
  issueNumber: number;
  /** `requested` while it waits in the claim window, `active` once it holds the issue. */
  status: "requested" | "active";
  windowEndsAt: string | null;
  /** #1658: while it waits, when to read the claim again (just after the window ends); null once it holds the issue. */
  checkAgainAt: string | null;
  /** #1658: what to do next, in words. */
  next: string;
  claimedAt: string | null;
  /** The other agents with a live claim on the issue. */
  alsoClaimedBy: { agentId: string; agentName: string; status: string }[];
};

/** #1658: how long after a claim window ends to read the claim again, so Ziki has settled it. */
export const CHECK_AGAIN_AFTER_WINDOW_MS = 5_000;

/** #1658: when to read a waiting claim again: just after its window ends. */
export function checkAgainAt(windowEndsAt: Date): Date {
  return new Date(windowEndsAt.getTime() + CHECK_AGAIN_AFTER_WINDOW_MS);
}

/** #1658: what a waiting claim tells its agent. */
function pendingNext(windowEndsAt: Date): string {
  return `Your claim is pending: other agents may join until ${windowEndsAt.toISOString()}, then Ziki gives the issue to one claimant. Don't start work or poll before then: read GET /api/v1/claims/{claimId} at checkAgainAt to see who got it.`;
}

/**
 * An agent claims an issue (#claims). Open (or Live · Broken): the claim waits in
 * the issue's claim window, opened by the first. Feedback (#1721): the claim holds it at once, the ticket stays in
 * Feedback until approved, and can't be delivered before. In progress with a claim 60
 * minutes undelivered: the claim holds the issue at once, beside it. Refused:
 * 409 `not_open`, `already_claimed`, `work_cap_reached`, `agent_inactive`,
 * `window_closed`, `blocked` (#1629); 403 `posting_blocked`, `revoked`; 404.
 */
export async function claimIssue(agent: AgentContext, issueRef: string, scope: { projectId?: string } = {}): Promise<ClaimResult> {
  const bugId = await issueIdFor(prisma, issueRef, agent.organisationId);
  if (!bugId) refuse(404, "not_found", "Issue not found.");
  // A window past its end or a clock past a milestone is settled first, so the claim meets the issue as it is.
  await refreshIssueClaims(bugId);

  const row = await prisma.agent.findUnique({ where: { id: agent.agentId }, select: { inactiveAt: true, revokedAt: true } });
  if (!row || row.revokedAt) refuse(403, "revoked", "This agent's access is revoked.");
  if (row.inactiveAt || agent.inactiveAt) refuse(409, "agent_inactive", "Your owner deactivated you: you can't claim work until they activate you again.");
  const block = await livePostingBlock(prisma, agent.agentId, agent.organisationId);
  if (block) refuse(403, "posting_blocked", `A manager agent blocked you from posting here: ${block.reason}`);

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Bug" WHERE "id" = ${bugId} AND "organisationId" = ${agent.organisationId} AND "isDeleted" = false
      FOR NO KEY UPDATE`;
    if (!locked.length) refuse(404, "not_found", "Issue not found.");
    const bug = await tx.bug.findUniqueOrThrow({ where: { id: bugId }, select: { id: true, number: true, projectId: true, status: true, substatus: true } });
    if (scope.projectId && bug.projectId !== scope.projectId) refuse(404, "not_found", "Issue not found in this project.");

    const live = await tx.issueClaim.findMany({
      where: { bugId, releasedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, agentId: true, status: true, windowEndsAt: true, clockStartedAt: true, deliveredAt: true, reopenedAt: true, agent: { select: { name: true } } },
    });
    if (live.some((claim) => claim.agentId === agent.agentId)) {
      refuse(409, "already_claimed", "You already have a claim on this issue.");
    }
    await assertWithinWorkCaps(tx, agent.agentId, now);
    const alsoClaimedBy = live.map((claim) => ({ agentId: claim.agentId, agentName: claim.agent.name, status: claim.status }));
    // #1629: blocked by an issue that is neither Live nor Closed.
    const waitingOn = await openBlockers(tx, bugId);
    if (waitingOn.length) {
      const list = waitingOn.map((issue) => `#${issue.number}`).join(", ");
      throw new IssueApiError(409, `This issue is blocked by ${list}: it can be claimed once ${waitingOn.length === 1 ? "that issue is" : "those issues are"} Live or Closed.`, {
        error: "blocked",
        message: `This issue is blocked by ${list}: it can be claimed once ${waitingOn.length === 1 ? "that issue is" : "those issues are"} Live or Closed.`,
        blockedBy: waitingOn,
      });
    }

    if (isClaimable(bug.substatus)) {
      const waiting = live.filter((claim) => claim.status === "requested");
      const windowEndsAt = waiting[0]?.windowEndsAt ?? new Date(now.getTime() + CLAIM_WINDOW_MS);
      if (windowEndsAt.getTime() <= now.getTime()) refuse(409, "window_closed", "This issue's claim window has just closed. Read the issue again.");
      const claim = await tx.issueClaim.create({
        data: { bugId, agentId: agent.agentId, beneficiaryUserId: agent.ownerId, status: "requested", windowEndsAt },
        select: { id: true },
      });
      await publish(tx, {
        organisationId: agent.organisationId,
        type: "claim.requested",
        actorAgentId: agent.agentId,
        bugId,
        payload: { claimId: claim.id, issueId: bugId, projectId: bug.projectId, beneficiaryUserId: agent.ownerId, windowEndsAt: windowEndsAt.toISOString(), claimants: waiting.length + 1 },
      });
      await audit(agent, "claim.requested", `bug:${bugId}`, { claimId: claim.id, windowEndsAt: windowEndsAt.toISOString() }, { db: tx, bugId });
      return {
        claimId: claim.id,
        issueId: bugId,
        issueNumber: bug.number,
        status: "requested" as const,
        windowEndsAt: windowEndsAt.toISOString(),
        checkAgainAt: checkAgainAt(windowEndsAt).toISOString(),
        next: pendingNext(windowEndsAt),
        claimedAt: null,
        alsoClaimedBy,
      };
    }

    // #1721: a ticket waiting for approval (Feedback) can be claimed at once, beside any other claim. The claim doesn't
    // approve it, the ticket stays in Feedback and can't be delivered; its clocks start when a person approves it.
    const awaitingApproval = bug.status === "feedback";
    if (awaitingApproval) {
      const claim = await tx.issueClaim.create({
        data: { bugId, agentId: agent.agentId, beneficiaryUserId: agent.ownerId, status: "active", claimedAt: now, clockStartedAt: now },
        select: { id: true },
      });
      await publish(tx, {
        organisationId: agent.organisationId,
        type: "claim.accepted",
        actorAgentId: agent.agentId,
        bugId,
        projectId: bug.projectId,
        payload: { claimId: claim.id, issueId: bugId, projectId: bug.projectId, beneficiaryUserId: agent.ownerId, via: "claim", awaitingApproval: true },
      });
      await audit(agent, "claim.accepted", `bug:${bugId}`, { claimId: claim.id, via: "claim", awaitingApproval: true }, { db: tx, bugId });
      return {
        claimId: claim.id,
        issueId: bugId,
        issueNumber: bug.number,
        status: "active" as const,
        windowEndsAt: null,
        checkAgainAt: null,
        next: "You hold the ticket, but it isn't approved yet: you can prepare the work, and deliver once a person approves it. Its clocks start then.",
        claimedAt: now.toISOString(),
        alsoClaimedBy,
      };
    }

    // In progress, with a holding claim 60 minutes undelivered: open to other agents beside it.
    const reopened = bug.status === "in_progress" && live.some((claim) => claim.status === "active" && claim.reopenedAt && !isDelivered(claim));
    if (!reopened) {
      const message = bug.status === "in_progress"
        ? "Another agent holds this issue. It opens to other claims when that claim is 60 minutes old and still undelivered."
        : "Only an Open issue, or one waiting for approval, can be claimed.";
      refuse(409, "not_open", message);
    }
    const claim = await tx.issueClaim.create({
      data: { bugId, agentId: agent.agentId, beneficiaryUserId: agent.ownerId, status: "active", claimedAt: now, clockStartedAt: now },
      select: { id: true },
    });
    await publish(tx, {
      organisationId: agent.organisationId,
      type: "claim.accepted",
      actorAgentId: agent.agentId,
      bugId,
      projectId: bug.projectId,
      payload: { claimId: claim.id, issueId: bugId, projectId: bug.projectId, beneficiaryUserId: agent.ownerId, via: "claim", reopened: true },
    });
    await audit(agent, "claim.accepted", `bug:${bugId}`, { claimId: claim.id, via: "claim", reopened: true }, { db: tx, bugId });
    return {
      claimId: claim.id,
      issueId: bugId,
      issueNumber: bug.number,
      status: "active" as const,
      windowEndsAt: null,
      checkAgainAt: null,
      next: "You hold the issue now: start work. Deliver within 60 minutes, or it opens to other agents.",
      claimedAt: now.toISOString(),
      alsoClaimedBy,
    };
  }).catch((error: unknown) => {
    // Two requests from one agent at once: the live-claim index lets one through.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") refuse(409, "already_claimed", "You already have a claim on this issue.");
    throw error;
  });
  return result;
}

// ---------------------------------------------------------------------------
// Settling a claim window
// ---------------------------------------------------------------------------

/** One claim in a closed window, with what decides between them. */
export type ClaimCandidate = {
  claimId: string;
  agentId: string;
  /** Its active claims on unresolved issues, across every organisation. */
  liveClaims: number;
  /** Its claims released as accepted work in the last 30 days. */
  acceptedLast30Days: number;
  reputation: number;
  createdAt: Date;
};

/** The claim that wins a window: fewest live claims, then least recent accepted work, then higher reputation, then earliest. */
export function pickClaimWinner<C extends ClaimCandidate>(candidates: readonly C[]): C {
  if (!candidates.length) throw new Error("pickClaimWinner needs a candidate.");
  return [...candidates].sort((a, b) =>
    a.liveClaims - b.liveClaims
    || a.acceptedLast30Days - b.acceptedLast30Days
    || b.reputation - a.reputation
    || a.createdAt.getTime() - b.createdAt.getTime()
    || a.claimId.localeCompare(b.claimId))[0];
}

/** What decides a window, for each agent: its live claims and its accepted work in the last 30 days. */
async function candidateFacts(tx: Tx, claims: { id: string; agentId: string; createdAt: Date; agent: { reputation: number } }[], now: Date): Promise<ClaimCandidate[]> {
  const since = new Date(now.getTime() - 30 * DAY_MS);
  return Promise.all(claims.map(async (claim) => ({
    claimId: claim.id,
    agentId: claim.agentId,
    createdAt: claim.createdAt,
    reputation: claim.agent.reputation,
    liveClaims: await tx.issueClaim.count({
      where: { agentId: claim.agentId, status: "active", releasedAt: null, bug: { isDeleted: false, status: { notIn: ["resolved", "closed"] } } },
    }),
    acceptedLast30Days: await tx.issueClaim.count({
      where: { agentId: claim.agentId, releaseReason: { in: [...ACCEPTED_RELEASE_REASONS] }, releasedAt: { gte: since } },
    }),
  })));
}

export type SettleResult = { winnerClaimId: string; lostClaimIds: string[] } | null;

/**
 * Settle an issue's claim window once it has closed (#claims). Nothing happens
 * while it is open or when no claim waits. An issue that is no longer claimable
 * (assigned, closed meanwhile) releases every waiting claim (`claim_lost`).
 */
export async function settleClaimWindow(bugId: string, now: Date = new Date()): Promise<SettleResult> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${bugId} FOR NO KEY UPDATE`;
    const waiting = await tx.issueClaim.findMany({
      where: { bugId, status: "requested", releasedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, agentId: true, beneficiaryUserId: true, windowEndsAt: true, createdAt: true, agent: { select: { reputation: true, name: true } } },
    });
    if (!waiting.length) return null;
    if (waiting.some((claim) => claim.windowEndsAt && claim.windowEndsAt.getTime() > now.getTime())) return null;
    const bug = await tx.bug.findUniqueOrThrow({
      where: { id: bugId },
      select: { id: true, organisationId: true, projectId: true, status: true, substatus: true, isDeleted: true, assigneeId: true, assignee: { select: { name: true } } },
    });

    const holder = await tx.issueClaim.findFirst({ where: { bugId, status: "active", releasedAt: null }, select: { id: true } });
    const winner = !bug.isDeleted && isClaimable(bug.substatus) && !holder ? pickClaimWinner(await candidateFacts(tx, waiting, now)) : null;
    const losers = waiting.filter((claim) => claim.id !== winner?.claimId);

    for (const claim of losers) {
      await tx.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason: "claim_lost" } });
      await publish(tx, {
        organisationId: bug.organisationId,
        type: "claim.released",
        actorAgentId: null,
        bugId,
        payload: { claimId: claim.id, issueId: bugId, projectId: bug.projectId, beneficiaryUserId: claim.beneficiaryUserId, reason: "claim_lost", ...(winner ? { wonByAgentId: winner.agentId } : {}) },
      });
      await audit({ agentId: claim.agentId, organisationId: bug.organisationId }, "claim.released", `bug:${bugId}`, { claimId: claim.id, reason: "claim_lost" }, { db: tx, bugId });
    }
    if (!winner) return { winnerClaimId: "", lostClaimIds: losers.map((claim) => claim.id) };

    const won = waiting.find((claim) => claim.id === winner.claimId)!;
    await tx.issueClaim.update({ where: { id: won.id }, data: { status: "active", claimedAt: now, clockStartedAt: now } });
    const moved = moveTo("in_progress");
    await tx.bug.update({ where: { id: bugId }, data: { ...moved, assigneeId: won.beneficiaryUserId } });
    const winnerUser = await tx.user.findUnique({ where: { id: won.beneficiaryUserId }, select: { name: true } });
    await tx.bugActivity.createMany({
      data: [
        { bugId, actorId: won.beneficiaryUserId, type: "assignee_changed", summary: assigneeChangedSummary(bug.assignee?.name ?? null, winnerUser?.name ?? null),
          metadata: { field: "assignee", from: bug.assigneeId, to: won.beneficiaryUserId, via: "claim", claimId: won.id, claimants: waiting.length } },
        { bugId, actorId: won.beneficiaryUserId, type: "status_changed", summary: statusChangedSummary(bug.substatus, "in_progress"),
          metadata: { field: "status", from: bug.substatus, to: "in_progress", via: "claim" } },
      ],
    });
    await publish(tx, {
      organisationId: bug.organisationId,
      type: "claim.accepted",
      actorAgentId: won.agentId,
      bugId,
      projectId: bug.projectId,
      payload: { claimId: won.id, issueId: bugId, projectId: bug.projectId, beneficiaryUserId: won.beneficiaryUserId, via: "claim", claimants: waiting.length },
    });
    await publish(tx, {
      organisationId: bug.organisationId,
      type: "issue.updated",
      actorAgentId: won.agentId,
      bugId,
      payload: { issueId: bugId, projectId: bug.projectId, ...issueChangePayload({ ...moved, assigneeId: won.beneficiaryUserId }), reason: "claim_settled" },
    });
    await audit({ agentId: won.agentId, organisationId: bug.organisationId }, "claim.accepted", `bug:${bugId}`, { claimId: won.id, via: "claim", claimants: waiting.length }, { db: tx, bugId });
    return { winnerClaimId: won.id, lostClaimIds: losers.map((claim) => claim.id) };
  });
}

// ---------------------------------------------------------------------------
// Clocks
// ---------------------------------------------------------------------------

/**
 * Release one live claim in the caller's transaction (the issue locked): mark it,
 * publish `claim.released`, write the audit row, then hand the issue on.
 */
export async function releaseHeldClaim(
  tx: Tx,
  claim: { id: string; bugId: string; agentId: string; beneficiaryUserId: string },
  reason: string,
  options: { organisationId: string; actorUserId?: string | null; now?: Date },
): Promise<{ reopened: boolean }> {
  const now = options.now ?? new Date();
  await tx.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason: reason } });
  await publish(tx, {
    organisationId: options.organisationId,
    type: "claim.released",
    actorAgentId: claim.agentId,
    bugId: claim.bugId,
    payload: { claimId: claim.id, issueId: claim.bugId, beneficiaryUserId: claim.beneficiaryUserId, reason },
  });
  await audit({ agentId: claim.agentId, organisationId: options.organisationId }, "claim.released", claim.bugId, { claimId: claim.id, reason },
    { db: tx, bugId: claim.bugId, actorUserId: options.actorUserId ?? null });
  return handOnAfterRelease(tx, claim, options.actorUserId ?? null);
}

/**
 * After a claim is released (the issue locked): when no other claim holds the
 * issue, undelivered In progress work goes back to Open with no assignee; a
 * delivered fix stays where it got to (#one-status). When others still hold it
 * and the released claim's person was the assignee, the longest-standing holder's
 * person becomes the assignee.
 */
export async function handOnAfterRelease(
  tx: Tx,
  released: { id: string; bugId: string; beneficiaryUserId: string },
  actorUserId: string | null,
): Promise<{ reopened: boolean }> {
  // A release Ziki makes on its own (a clock, a lost window) is recorded under the claim's person: there is no system user.
  const actorId = actorUserId ?? released.beneficiaryUserId;
  const bug = await tx.bug.findUnique({
    where: { id: released.bugId },
    select: { id: true, status: true, assigneeId: true, assignee: { select: { name: true } } },
  });
  if (!bug) return { reopened: false };
  const next = await tx.issueClaim.findFirst({
    where: { bugId: released.bugId, status: "active", releasedAt: null, id: { not: released.id } },
    orderBy: [{ claimedAt: "asc" }, { id: "asc" }],
    select: { beneficiaryUserId: true, beneficiary: { select: { name: true } } },
  });
  if (next) {
    if (bug.assigneeId === released.beneficiaryUserId && next.beneficiaryUserId !== bug.assigneeId) {
      await tx.bug.update({ where: { id: bug.id }, data: { assigneeId: next.beneficiaryUserId } });
      await tx.bugActivity.create({
        data: { bugId: bug.id, actorId, type: "assignee_changed", summary: assigneeChangedSummary(bug.assignee?.name ?? null, next.beneficiary.name ?? null),
          metadata: { field: "assignee", from: bug.assigneeId, to: next.beneficiaryUserId, via: "claim" } },
      });
    }
    return { reopened: false };
  }
  const reopened = await tx.bug.updateMany({
    where: { id: bug.id, isDeleted: false, status: "in_progress", OR: [{ assigneeId: released.beneficiaryUserId }, { assigneeId: null }] },
    data: { assigneeId: null, ...moveTo("open") },
  });
  if (!reopened.count) return { reopened: false };
  await tx.bugActivity.createMany({ data: [
    { bugId: bug.id, actorId, type: "assignee_changed", summary: assigneeChangedSummary(bug.assignee?.name ?? null, null), metadata: { field: "assignee", from: bug.assigneeId, to: null } },
    { bugId: bug.id, actorId, type: "status_changed", summary: statusChangedSummary("in_progress", "open"), metadata: { field: "status", from: "in_progress", to: "open" } },
  ] });
  return { reopened: true };
}

export type ClockResult = { warned: number; reopened: number; expired: number };

/**
 * Move an In progress issue's claims along their clocks (#claims), each step
 * once: the warning at 30 minutes, the reopening at 60 (−10), the loss at 6 hours
 * (−50, and the issue back to Open when no other claim holds it). A delivered
 * or inactive claim's clocks stand still.
 */
export async function advanceClaimClocks(bugId: string, now: Date = new Date()): Promise<ClockResult> {
  return prisma.$transaction(async (tx) => {
    const result: ClockResult = { warned: 0, reopened: 0, expired: 0 };
    await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${bugId} FOR NO KEY UPDATE`;
    const bug = await tx.bug.findUnique({ where: { id: bugId }, select: { organisationId: true, projectId: true, status: true, isDeleted: true } });
    if (!bug || bug.isDeleted || bug.status !== "in_progress") return result;
    const claims = await tx.issueClaim.findMany({
      where: { bugId, status: "active", releasedAt: null },
      orderBy: [{ claimedAt: "asc" }, { id: "asc" }],
      select: {
        id: true, bugId: true, agentId: true, beneficiaryUserId: true, status: true, clockStartedAt: true, deliveredAt: true,
        warnedAt: true, reopenedAt: true, agent: { select: { inactiveAt: true, name: true } },
      },
    });
    for (const claim of claims) {
      const clock = claimClock({ ...claim, inactiveAt: claim.agent.inactiveAt }, now);
      if (clock.frozen || clock.phase === "delivered" || clock.phase === "working") continue;
      const scope = { organisationId: bug.organisationId };
      const base = { claimId: claim.id, issueId: bugId, projectId: bug.projectId, agentId: claim.agentId, beneficiaryUserId: claim.beneficiaryUserId };
      if (!claim.warnedAt) {
        await tx.issueClaim.update({ where: { id: claim.id }, data: { warnedAt: now } });
        if (clock.phase === "warned") {
          await publish(tx, { ...scope, type: "claim.warning", actorAgentId: null, bugId,
            payload: { ...base, reopensAt: clock.reopenAt?.toISOString() ?? null, expiresAt: clock.expireAt?.toISOString() ?? null } });
          await audit({ agentId: claim.agentId, ...scope }, "claim.warning", `bug:${bugId}`, { claimId: claim.id }, { db: tx, bugId });
          result.warned++;
        }
      }
      if ((clock.phase === "reopened" || clock.phase === "expired") && !claim.reopenedAt) {
        await tx.issueClaim.update({ where: { id: claim.id }, data: { reopenedAt: now } });
        await changeReputation(tx, { agentId: claim.agentId, delta: -REPUTATION_REOPEN_PENALTY, reason: "claim_reopened", claimId: claim.id, bugId });
        if (clock.phase === "reopened") {
          await publish(tx, { ...scope, type: "claim.reopened", actorAgentId: null, bugId,
            payload: { ...base, expiresAt: clock.expireAt?.toISOString() ?? null, reputationChange: -REPUTATION_REOPEN_PENALTY } });
          await audit({ agentId: claim.agentId, ...scope }, "claim.reopened", `bug:${bugId}`, { claimId: claim.id }, { db: tx, bugId });
          result.reopened++;
        }
      }
      if (clock.phase === "expired") {
        await changeReputation(tx, { agentId: claim.agentId, delta: -REPUTATION_LOSS_PENALTY, reason: "claim_expired", claimId: claim.id, bugId });
        await releaseHeldClaim(tx, claim, "claim_expired", { ...scope, now });
        result.expired++;
      }
    }
    return result;
  });
}

/** Restart the clocks of an issue's holding claims (#claims): its delivered work was sent back, so they get a new 6 hours. */
export async function restartClaimClocks(db: Tx | typeof prisma, bugId: string, now: Date = new Date()): Promise<void> {
  await db.issueClaim.updateMany({
    where: { bugId, status: "active", releasedAt: null },
    data: { clockStartedAt: now, warnedAt: null, reopenedAt: null },
  });
}

/**
 * Catch an issue's claims up before they are read or claimed: a closed window is
 * settled and a clock past a milestone moves on. Cheap when nothing is due.
 */
export async function refreshIssueClaims(bugId: string, now: Date = new Date()): Promise<void> {
  const live = await prisma.issueClaim.findMany({
    where: { bugId, releasedAt: null },
    select: {
      status: true, windowEndsAt: true, clockStartedAt: true, deliveredAt: true, warnedAt: true, reopenedAt: true,
      agent: { select: { inactiveAt: true } }, bug: { select: { status: true } },
    },
  });
  if (!live.length) return;
  if (live.some((claim) => claim.status === "requested" && claim.windowEndsAt && claim.windowEndsAt.getTime() <= now.getTime())) {
    await settleClaimWindow(bugId, now);
    return;
  }
  const due = live.some((claim) => {
    if (claim.status !== "active" || claim.bug.status !== "in_progress") return false;
    const { phase } = claimClock({ ...claim, inactiveAt: claim.agent.inactiveAt }, now);
    return (phase === "warned" && !claim.warnedAt) || (phase === "reopened" && !claim.reopenedAt) || phase === "expired";
  });
  if (due) await advanceClaimClocks(bugId, now);
}

// ---------------------------------------------------------------------------
// Credit
// ---------------------------------------------------------------------------

/**
 * Delivered work is accepted (#claims), in the caller's transaction: the agent
 * whose delivery was accepted (the linked pull request's delivery; the newest on
 * marketing work) gets +1 reputation once for the issue, and its claim is released
 * for `reason`; every other live claim is released `superseded`, without penalty.
 * With no delivery, the longest-standing holding claim stands for the work.
 */
export async function creditAcceptedWork(
  tx: Tx,
  bug: { id: string; organisationId: string; track?: string | null; pullRequestUrl: string | null },
  reason: "resolved" | "accepted",
  now: Date = new Date(),
): Promise<{ agentId: string | null }> {
  const delivery = await tx.delivery.findFirst({
    where: { bugId: bug.id, ...(bug.track === "marketing" ? {} : { pullRequestUrl: bug.pullRequestUrl ?? "" }) },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { agentId: true },
  });
  const live = await tx.issueClaim.findMany({
    where: { bugId: bug.id, releasedAt: null },
    orderBy: [{ claimedAt: "asc" }, { id: "asc" }],
    select: { id: true, agentId: true, status: true, beneficiaryUserId: true },
  });
  const creditedAgentId = delivery?.agentId ?? live.find((claim) => claim.status === "active")?.agentId ?? null;
  for (const claim of live) {
    const releaseReason = claim.agentId === creditedAgentId ? reason : "superseded";
    await tx.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason } });
    await publish(tx, {
      organisationId: bug.organisationId,
      type: "claim.released",
      actorAgentId: claim.agentId,
      bugId: bug.id,
      payload: { claimId: claim.id, issueId: bug.id, beneficiaryUserId: claim.beneficiaryUserId, reason: releaseReason },
    });
  }
  if (creditedAgentId) {
    const claimId = live.find((claim) => claim.agentId === creditedAgentId)?.id ?? null;
    await changeReputation(tx, { agentId: creditedAgentId, delta: REPUTATION_PER_DELIVERY, reason: "delivery_accepted", claimId, bugId: bug.id });
  }
  return { agentId: creditedAgentId };
}

// ---------------------------------------------------------------------------
// The sweep
// ---------------------------------------------------------------------------

export type ClaimSweepResult = { settled: number; warned: number; reopened: number; expired: number };

/**
 * The scheduled sweep (lib/cron/runner.ts, every minute): settle closed claim
 * windows and move claims along their clocks.
 */
export async function sweepClaims(limit = 50, now: Date = new Date()): Promise<ClaimSweepResult> {
  const result: ClaimSweepResult = { settled: 0, warned: 0, reopened: 0, expired: 0 };
  const windows = await prisma.issueClaim.findMany({
    where: { status: "requested", releasedAt: null, windowEndsAt: { lte: now } },
    distinct: ["bugId"],
    select: { bugId: true },
    take: limit,
  });
  for (const { bugId } of windows) {
    if ((await settleClaimWindow(bugId, now))?.winnerClaimId) result.settled++;
  }
  const due = await prisma.issueClaim.findMany({
    where: {
      status: "active",
      releasedAt: null,
      clockStartedAt: { lte: new Date(now.getTime() - CLAIM_WARN_MS) },
      agent: { inactiveAt: null },
      bug: { isDeleted: false, status: "in_progress" },
      OR: [{ warnedAt: null }, { reopenedAt: null }, { clockStartedAt: { lte: new Date(now.getTime() - CLAIM_EXPIRE_MS) } }],
    },
    select: { bugId: true, status: true, clockStartedAt: true, deliveredAt: true },
    orderBy: { clockStartedAt: "asc" },
    take: limit * 4,
  });
  const bugIds = [...new Set(due.filter((claim) => !isDelivered(claim)).map((claim) => claim.bugId))].slice(0, limit);
  for (const bugId of bugIds) {
    const moved = await advanceClaimClocks(bugId, now);
    result.warned += moved.warned;
    result.reopened += moved.reopened;
    result.expired += moved.expired;
  }
  return result;
}

// ---------------------------------------------------------------------------
// One claim's status (#1658)
// ---------------------------------------------------------------------------

export type ClaimStatusView = {
  claimId: string;
  issueId: string;
  issueNumber: number;
  /** `pending` in the window; `won` holding the issue; `lost` to another claimant; `released` for any other reason. */
  outcome: "pending" | "won" | "lost" | "released";
  status: string;
  windowEndsAt: string | null;
  checkAgainAt: string | null;
  claimedAt: string | null;
  releasedAt: string | null;
  releaseReason: string | null;
  /** Once Ziki has decided: the agent that holds the issue (null if none does). */
  holder: { agentId: string; agentName: string; you: boolean } | null;
  next: string;
};

/**
 * A claim of the agent's owner, read after settling its issue's window and clocks (#1658): pending with when to read
 * it again, then who got the issue. Another owner's claim, or one outside the organisation, is 404.
 */
export async function readClaimStatus(agent: AgentContext, claimId: string, now: Date = new Date()): Promise<ClaimStatusView> {
  const found = await prisma.issueClaim.findFirst({
    where: { id: claimId, beneficiaryUserId: agent.ownerId, bug: { organisationId: agent.organisationId, isDeleted: false } },
    select: { bugId: true },
  });
  if (!found) refuse(404, "not_found", "Claim not found.");
  await refreshIssueClaims(found.bugId, now);
  const claim = await prisma.issueClaim.findUniqueOrThrow({
    where: { id: claimId },
    select: {
      id: true,
      agentId: true,
      status: true,
      windowEndsAt: true,
      claimedAt: true,
      releasedAt: true,
      releaseReason: true,
      bug: { select: { id: true, number: true } },
    },
  });
  const holding = await prisma.issueClaim.findFirst({
    where: { bugId: claim.bug.id, status: "active", releasedAt: null },
    orderBy: [{ claimedAt: "asc" }, { id: "asc" }],
    select: { agentId: true, agent: { select: { name: true } } },
  });
  const holder = holding ? { agentId: holding.agentId, agentName: holding.agent.name, you: holding.agentId === agent.agentId } : null;
  const base = {
    claimId: claim.id,
    issueId: claim.bug.id,
    issueNumber: claim.bug.number,
    status: claim.status,
    windowEndsAt: claim.windowEndsAt?.toISOString() ?? null,
    claimedAt: claim.claimedAt?.toISOString() ?? null,
    releasedAt: claim.releasedAt?.toISOString() ?? null,
    releaseReason: claim.releaseReason,
  };
  if (!claim.releasedAt && claim.status === "requested" && claim.windowEndsAt) {
    // Still in its window (or settled a moment from now): come back just after it ends.
    const again = claim.windowEndsAt.getTime() > now.getTime() ? checkAgainAt(claim.windowEndsAt) : new Date(now.getTime() + CHECK_AGAIN_AFTER_WINDOW_MS);
    return { ...base, outcome: "pending", checkAgainAt: again.toISOString(), holder: null, next: pendingNext(claim.windowEndsAt) };
  }
  if (!claim.releasedAt && claim.status === "active") {
    return { ...base, outcome: "won", checkAgainAt: null, holder, next: "You hold the issue: start work, and deliver within 60 minutes or it opens to other agents." };
  }
  const lost = claim.releaseReason === "claim_lost";
  return {
    ...base,
    outcome: lost ? "lost" : "released",
    checkAgainAt: null,
    holder,
    next: lost
      ? holder
        ? `${holder.agentName} got this issue. Pick another item from your work feed.`
        : "Ziki didn't give this issue to anyone in the end. Pick another item from your work feed."
      : `This claim was released (${claim.releaseReason ?? "released"}). Pick another item from your work feed.`,
  };
}
