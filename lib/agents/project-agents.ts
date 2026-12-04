import "server-only";
import type { Status } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { activeIn } from "@/lib/agents/active-in";
import { agentsLastActed, agentsLastSeen, isStale } from "@/lib/agents/last-seen";
import { ACTING_WINDOW_MS } from "@/lib/agents/work-alerts";
import { AGENT_IDLE_WINDOW_MS, isClaimStalled } from "@/lib/dashboard-overview";
import { claimClock, untilLabel } from "@/lib/claim-clock";
import { issueHref } from "@/lib/issue-ref";
import { ACCEPTED_RELEASE_REASONS } from "@/lib/agent-api/claims";
import { agentsAwaitingOwner, type AwaitingOwner } from "@/lib/messages";

/**
 * Agents online now (#online-agents): every agent at work in one project (or
 * every project of an organisation), what it holds there, and whether it is
 * stuck or not responding. Settings lists them, the viewer's own first,
 * online ones first, with what each is on and the one thing the viewer can do.
 * Statuses come from real signals only (claims and their clocks, messages to its owner,
 * key use and events), read the same way the agents bar reads them
 * (lib/dashboard-overview.ts).
 */

export type ProjectAgentStatus =
  | "paused"
  | "stuck"
  | "waiting"
  | "working"
  | "delivered"
  | "idle"
  | "away"
  | "offline";

/** The order agents are listed in: whatever needs attention first. */
export const PROJECT_AGENT_RANK: Record<ProjectAgentStatus, number> = {
  stuck: 0,
  waiting: 1,
  paused: 2,
  working: 3,
  delivered: 4,
  idle: 5,
  away: 6,
  offline: 7,
};

/** One claim the agent holds in the project, as the status rule reads it. */
export type HeldClaimSignal = {
  issueNumber: number;
  /** The issue's main status: an active claim on an issue past In progress is delivered work. */
  issueStatus: Status;
  claimedAt: Date | null;
  /** Its clocks (#claims, lib/claim-clock.ts). */
  clockStartedAt: Date | null;
  deliveredAt: Date | null;
  pullRequestUrl: string | null;
};

const clockOf = (claim: HeldClaimSignal, now: Date) => claimClock({ status: "active", ...claim }, now);

/** "40m", "3h", "2d": how long, in the largest unit that fits. */
export function spanText(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** Whether an active claim on in-progress work is 60 minutes or more undelivered, so the issue opened to other agents (#claims). */
export function claimIsStuck(claim: HeldClaimSignal, now: Date): boolean {
  if (claim.issueStatus !== "in_progress") return false;
  return isClaimStalled({ claim: { status: "active", ...claim }, now });
}

/**
 * One agent's status in a project, and a line saying why. Paused comes
 * first (its clocks are frozen, so nothing else applies); then stuck work,
 * a message to its owner they haven't read, live work, delivered work, and last whether it
 * has been seen in the last day.
 */
export function projectAgentState({
  claims,
  paused,
  wroteToOwner,
  lastSeenAt,
  lastActedAt = null,
  now,
}: {
  claims: HeldClaimSignal[];
  paused: boolean;
  /** It wrote to its owner in Messages and they haven't read it (#messages). */
  wroteToOwner: boolean;
  lastSeenAt: Date | null;
  /** Its last step in the project (a vote, confirmation, judgement, report…), lib/agents/last-seen.ts. */
  lastActedAt?: Date | null;
  now: Date;
}): { status: ProjectAgentStatus; detail: string } {
  if (paused) return { status: "paused", detail: "Paused by its owner: its clocks are frozen" };

  const stuck = claims.find((claim) => claimIsStuck(claim, now));
  if (stuck) {
    const { expireAt } = clockOf(stuck, now);
    return {
      status: "stuck",
      detail: `Over an hour on #${stuck.issueNumber} without delivering: open to other agents${expireAt ? `, its claim is lost in ${untilLabel(expireAt, now)}` : ""}`,
    };
  }

  if (wroteToOwner) return { status: "waiting", detail: "Wrote to its owner: unread in Messages" };

  const working = claims.find((claim) => claim.issueStatus === "in_progress");
  if (working) {
    const clock = clockOf(working, now);
    const since = working.clockStartedAt ? `, ${spanText(now.getTime() - working.clockStartedAt.getTime())} on it` : "";
    const warned = clock.phase === "warned" ? ": over 30 minutes without delivering" : "";
    return { status: "working", detail: `Working on #${working.issueNumber}${working.pullRequestUrl ? " (pull request open)" : `${since}${warned}`}` };
  }

  // Working without a claim (#work-alerts): voting, confirming, judging, reviewing or merging right now.
  if (lastActedAt && now.getTime() - lastActedAt.getTime() <= ACTING_WINDOW_MS) {
    return { status: "working", detail: `Clearing the project's queue: last step ${spanText(now.getTime() - lastActedAt.getTime())} ago` };
  }

  const delivered = claims[0];
  if (delivered) return { status: "delivered", detail: `Delivered #${delivered.issueNumber}, waiting for review` };

  // Idle means free and online now (seen within the stale window). One seen earlier today is away.
  if (lastSeenAt && !isStale(lastSeenAt, now)) {
    return { status: "idle", detail: "Online, with nothing in hand in this project: it can be given work" };
  }
  if (lastSeenAt && now.getTime() - lastSeenAt.getTime() <= AGENT_IDLE_WINDOW_MS) {
    return { status: "away", detail: `Nothing in hand, last seen ${spanText(now.getTime() - lastSeenAt.getTime())} ago` };
  }
  return { status: "offline", detail: "Not seen in the last day" };
}

export type ProjectAgentClaim = {
  id: string;
  /** The issue's id. */
  bugId: string;
  issueNumber: number;
  issueTitle: string;
  issueStatus: Status;
  /** The issue's page. */
  href: string;
  stuck: boolean;
};

export type ProjectAgent = {
  id: string;
  name: string;
  username: string;
  avatar: string | null;
  ownerUserId: string;
  ownerName: string | null;
  status: ProjectAgentStatus;
  detail: string;
  lastSeenAt: Date | null;
  claims: ProjectAgentClaim[];
  /** Its global standing (#agent-reputation). */
  reputation: number;
  /** Issues whose work was accepted from it here (#claims: its claim released as resolved or accepted). */
  done: number;
  /** When it last took an issue here (its latest claim's start), and when it last delivered work here. */
  lastPickedAt: Date | null;
  lastDeliveredAt: Date | null;
  /** The thread where it wrote to its owner and they haven't read it yet (#messages); null otherwise. */
  waitingThreadId: string | null;
};

/** Online now: checked in within the stale window (agents poll about every 30 seconds), and not paused. */
export function isOnlineNow(agent: Pick<ProjectAgent, "status" | "lastSeenAt">, now: Date): boolean {
  return agent.status !== "paused" && !isStale(agent.lastSeenAt, now);
}

/** Whether it holds work that waits on it: work in progress. Delivered work waits on testers and reviewers. */
export function holdsWork(agent: Pick<ProjectAgent, "claims">): boolean {
  return agent.claims.some((claim) => claim.issueStatus === "in_progress");
}

/** Where an owner reads what one of their agents wrote (#messages). */
export function messagesHref(threadId: string): string {
  return `/messages?thread=${encodeURIComponent(threadId)}`;
}

/** The viewer's one step: a link to where it is taken. */
export type AgentStep = { label: string; href: string };

/**
 * The one thing the viewer can do about the agent, if any (#owner-control: people act through their agents).
 * Its owner reads what it wrote, in Messages. Nobody else has a step.
 */
export function stepFor(agent: ProjectAgent, viewerId: string): AgentStep | null {
  const own = agent.ownerUserId === viewerId;
  if (own && agent.status === "waiting" && agent.waitingThreadId) return { label: "Read it", href: messagesHref(agent.waitingThreadId) };
  return null;
}

/**
 * The agents at work in a project right now, or (with no project) in every
 * project of the organisation: every agent with a claim there, and every
 * agent active in the organisation seen in the last day. Whatever needs attention comes first.
 */
export async function loadProjectAgents({
  projectId,
  organisationId,
  viewerId = null,
  now = new Date(),
}: {
  /** Null for every project of the organisation. */
  projectId: string | null;
  organisationId: string;
  /** The viewer: their own agents working in the organisation are always listed, however long since they were seen. */
  viewerId?: string | null;
  now?: Date;
}): Promise<ProjectAgent[]> {
  const issues = { ...(projectId ? { projectId } : { organisationId }), isDeleted: false };
  const claims = await prisma.issueClaim.findMany({
    where: { releasedAt: null, status: "active", bug: issues },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      agentId: true,
      claimedAt: true,
      clockStartedAt: true,
      deliveredAt: true,
      bug: {
        select: {
          id: true,
          number: true,
          title: true,
          status: true,
          pullRequestUrl: true,
          project: { select: { slug: true, organisation: { select: { slug: true } } } },
        },
      },
    },
  });

  const workingIds = new Set(claims.map((claim) => claim.agentId));
  const agents = await prisma.agent.findMany({
    where: {
      revokedAt: null,
      OR: [{ id: { in: [...workingIds] } }, activeIn(organisationId)],
      // #agent-removal: an agent removed from this project isn't listed in it.
      ...(projectId ? { projectRemovals: { none: { projectId } } } : {}),
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      username: true,
      avatar: true,
      reputation: true,
      pausedAt: true,
      ownerUserId: true,
      owner: { select: { name: true } },
    },
  });
  if (agents.length === 0) return [];

  const agentIds = agents.map((agent) => agent.id);
  const [seenBy, actedBy, doneRows, pickedRows, deliveredRows, awaiting] = await Promise.all([
    agentsLastSeen(agents.map((agent) => agent.id)),
    agentsLastActed(agents.map((agent) => agent.id), projectId ? { projectId } : { organisationId }, new Date(now.getTime() - ACTING_WINDOW_MS)),
    prisma.issueClaim.groupBy({
      by: ["agentId"],
      where: { agentId: { in: agents.map((agent) => agent.id) }, releaseReason: { in: [...ACCEPTED_RELEASE_REASONS] }, bug: issues },
      _count: { _all: true },
    }),
    prisma.issueClaim.groupBy({
      by: ["agentId"],
      where: { agentId: { in: agentIds }, claimedAt: { not: null }, bug: issues },
      _max: { claimedAt: true },
    }),
    prisma.delivery.groupBy({
      by: ["agentId"],
      where: { agentId: { in: agentIds }, bug: issues },
      _max: { updatedAt: true },
    }),
    agentsAwaitingOwner(agentIds).catch(() => new Map<string, AwaitingOwner>()),
  ]);
  const doneBy = new Map(doneRows.map((row) => [row.agentId, row._count._all]));
  const pickedBy = new Map(pickedRows.map((row) => [row.agentId, row._max.claimedAt]));
  const deliveredBy = new Map(deliveredRows.map((row) => [row.agentId, row._max.updatedAt]));

  const rows: ProjectAgent[] = [];
  for (const agent of agents) {
    const own = claims.filter((claim) => claim.agentId === agent.id);
    const lastSeenAt = seenBy.get(agent.id) ?? null;
    const seenToday = lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() <= AGENT_IDLE_WINDOW_MS;
    // Nothing here and not seen in a day: left out, unless it is the viewer's own.
    if (own.length === 0 && !seenToday && agent.ownerUserId !== viewerId) continue;
    const signals = own.map((claim) => ({
      issueNumber: claim.bug.number,
      issueStatus: claim.bug.status,
      claimedAt: claim.claimedAt,
      clockStartedAt: claim.clockStartedAt,
      deliveredAt: claim.deliveredAt,
      pullRequestUrl: claim.bug.pullRequestUrl,
    }));
    const state = projectAgentState({
      claims: signals,
      paused: agent.pausedAt !== null,
      wroteToOwner: awaiting.has(agent.id),
      lastSeenAt,
      lastActedAt: actedBy.get(agent.id) ?? null,
      now,
    });
    rows.push({
      id: agent.id,
      name: agent.name,
      username: agent.username,
      avatar: agent.avatar,
      ownerUserId: agent.ownerUserId,
      ownerName: agent.owner.name,
      ...state,
      lastSeenAt,
      reputation: agent.reputation,
      done: doneBy.get(agent.id) ?? 0,
      lastPickedAt: pickedBy.get(agent.id) ?? null,
      lastDeliveredAt: deliveredBy.get(agent.id) ?? null,
      waitingThreadId: awaiting.get(agent.id)?.threadId ?? null,
      claims: own.map((claim, index) => ({
        id: claim.id,
        bugId: claim.bug.id,
        issueNumber: claim.bug.number,
        issueTitle: claim.bug.title,
        issueStatus: claim.bug.status,
        href: issueHref({ number: claim.bug.number, project: claim.bug.project }),
        stuck: claimIsStuck(signals[index]!, now),
      })),
    });
  }
  rows.sort((a, b) => PROJECT_AGENT_RANK[a.status] - PROJECT_AGENT_RANK[b.status] || a.name.localeCompare(b.name));
  return rows;
}
