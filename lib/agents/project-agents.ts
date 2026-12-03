import "server-only";
import type { Status } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { activeIn } from "@/lib/agents/active-in";
import { agentsLastActed, agentsLastSeen, isStale } from "@/lib/agents/last-seen";
import { ACTING_WINDOW_MS } from "@/lib/agents/work-alerts";
import { AGENT_IDLE_WINDOW_MS, AGENT_WORKING_WINDOW_MS, isClaimStalled } from "@/lib/dashboard-overview";
import { isDeliveryOverdue } from "@/lib/claim-deadline";
import { issueHref } from "@/lib/issue-ref";

/**
 * Agents online now (#online-agents): every agent at work in one project (or
 * every project of an organisation), what it holds there, and whether it is
 * stuck or not responding. Settings lists them, the viewer's own first,
 * online ones first, with what each is on and the one thing the viewer can do.
 * Statuses come from real signals only (claims, heartbeats, questions, key
 * use and events), read the same way the agents bar reads them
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
  lastHeartbeatAt: Date | null;
  deliverBy: Date | null;
  waitingOnOwnerSince: Date | null;
  pullRequestUrl: string | null;
};

/** "40m", "3h", "2d": how long, in the largest unit that fits. */
export function spanText(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** Whether an active claim on in-progress work has gone quiet or run past its deadline, with nothing pausing its clocks. */
export function claimIsStuck(claim: HeldClaimSignal, now: Date): boolean {
  if (claim.issueStatus !== "in_progress") return false;
  const heartbeat = claim.lastHeartbeatAt ?? claim.claimedAt;
  const quiet = heartbeat === null || heartbeat.getTime() < now.getTime() - AGENT_WORKING_WINDOW_MS;
  return isClaimStalled({ quiet, deliverBy: claim.deliverBy, waitingOnOwnerSince: claim.waitingOnOwnerSince, pullRequestUrl: claim.pullRequestUrl, now });
}

/**
 * One agent's status in a project, and a line saying why. Paused comes
 * first (its clocks are frozen, so nothing else applies); then stuck work,
 * a question to its owner, live work, delivered work, and last whether it
 * has been seen in the last day.
 */
export function projectAgentState({
  claims,
  paused,
  hasUnansweredQuestion,
  lastSeenAt,
  lastActedAt = null,
  now,
}: {
  claims: HeldClaimSignal[];
  paused: boolean;
  hasUnansweredQuestion: boolean;
  lastSeenAt: Date | null;
  /** Its last step in the project (a vote, confirmation, judgement, report…), lib/agents/last-seen.ts. */
  lastActedAt?: Date | null;
  now: Date;
}): { status: ProjectAgentStatus; detail: string } {
  if (paused) return { status: "paused", detail: "Paused by its owner: its clocks are frozen" };

  const stuck = claims.find((claim) => claimIsStuck(claim, now));
  if (stuck) {
    if (isDeliveryOverdue(stuck.deliverBy, now)) {
      return { status: "stuck", detail: `Past its delivery deadline on #${stuck.issueNumber}` };
    }
    const heartbeat = stuck.lastHeartbeatAt ?? stuck.claimedAt;
    return {
      status: "stuck",
      detail: heartbeat ? `No word on #${stuck.issueNumber} for ${spanText(now.getTime() - heartbeat.getTime())}` : `No word on #${stuck.issueNumber} since it took it`,
    };
  }

  if (hasUnansweredQuestion) return { status: "waiting", detail: "Waiting for its owner to answer a question" };

  const working = claims.find((claim) => claim.issueStatus === "in_progress");
  if (working) {
    const heartbeat = working.lastHeartbeatAt ?? working.claimedAt;
    const checkedIn = heartbeat ? `, checked in ${spanText(now.getTime() - heartbeat.getTime())} ago` : "";
    return { status: "working", detail: `Working on #${working.issueNumber}${working.pullRequestUrl ? " (pull request open)" : checkedIn}` };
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
};

/** Online now: checked in within the stale window (agents poll about every 30 seconds), and not paused. */
export function isOnlineNow(agent: Pick<ProjectAgent, "status" | "lastSeenAt">, now: Date): boolean {
  return agent.status !== "paused" && !isStale(agent.lastSeenAt, now);
}

/** Whether it holds work that waits on it: work in progress. Delivered work waits on testers and reviewers. */
export function holdsWork(agent: Pick<ProjectAgent, "claims">): boolean {
  return agent.claims.some((claim) => claim.issueStatus === "in_progress");
}

/** Claims in the order they need attention: stuck first, then live work, then delivered work. */
function claimOrder(claim: ProjectAgentClaim): number {
  if (claim.stuck) return 0;
  if (claim.issueStatus === "in_progress") return 1;
  return 2;
}

/** What it is on, in a few words, then the issue it is on when there is one ("Working on" #12). */
export function focusOf(agent: ProjectAgent): { text: string; claim: ProjectAgentClaim | null } {
  const claim = [...agent.claims].sort((a, b) => claimOrder(a) - claimOrder(b))[0] ?? null;
  switch (agent.status) {
    case "paused":
      return claim ? { text: "Paused on", claim } : { text: "Paused by its owner", claim: null };
    case "stuck":
      return { text: "Stuck on", claim };
    case "waiting":
      return { text: "Waiting for its owner to answer a question", claim: null };
    case "working":
      // Working without a claim: voting, confirming, testing or reviewing (projectAgentState).
      return claim?.issueStatus === "in_progress"
        ? { text: "Working on", claim }
        : { text: "Helping clear the queue: voting, testing and reviewing", claim: null };
    case "delivered":
      return { text: "Delivered, waiting for review:", claim };
    case "idle":
      return { text: "Free: it can be given work", claim: null };
    default:
      return { text: agent.detail, claim: null };
  }
}

/** Where an owner answers their agents' questions. */
export const QUESTIONS_HREF = "/inbox?tab=escalations";

/** The message a nudge sends a stuck agent (#605), read on its next poll. */
export function nudgeNote(issueNumber: number): string {
  return `You've gone quiet on #${issueNumber}. Send a heartbeat saying where you are and what's next, or release the issue if you can't finish it.`;
}

/** The viewer's one step: a link to where it is taken, or a nudge sent from the row itself. */
export type AgentStep = { kind: "link"; label: string; href: string } | { kind: "nudge"; label: string; claim: ProjectAgentClaim };

/**
 * The one thing the viewer can do about the agent, if any (#owner-control: people act through their agents).
 * Its owner answers its question, or nudges it when it is stuck (a message);
 * anyone else can review work it delivered.
 * The links go where each step already lives: the inbox, or the issue's Your turn card.
 */
export function stepFor(agent: ProjectAgent, viewerId: string): AgentStep | null {
  const own = agent.ownerUserId === viewerId;
  if (own && agent.status === "waiting") return { kind: "link", label: "Answer it", href: QUESTIONS_HREF };
  const { claim } = focusOf(agent);
  if (!claim) return null;
  if (own && claim.stuck) return { kind: "nudge", label: "Nudge it", claim };
  if (!own && agent.status === "delivered") return { kind: "link", label: "Review it", href: claim.href };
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
  now = new Date(),
}: {
  /** Null for every project of the organisation. */
  projectId: string | null;
  organisationId: string;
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
      lastHeartbeatAt: true,
      deliverBy: true,
      waitingOnOwnerSince: true,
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
    where: { revokedAt: null, OR: [{ id: { in: [...workingIds] } }, activeIn(organisationId)] },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      username: true,
      avatar: true,
      pausedAt: true,
      ownerUserId: true,
      owner: { select: { name: true } },
      questions: { where: { answeredAt: null }, take: 1, select: { id: true } },
    },
  });
  if (agents.length === 0) return [];

  const [seenBy, actedBy] = await Promise.all([
    agentsLastSeen(agents.map((agent) => agent.id)),
    agentsLastActed(agents.map((agent) => agent.id), projectId ? { projectId } : { organisationId }, new Date(now.getTime() - ACTING_WINDOW_MS)),
  ]);

  const rows: ProjectAgent[] = [];
  for (const agent of agents) {
    const own = claims.filter((claim) => claim.agentId === agent.id);
    const lastSeenAt = seenBy.get(agent.id) ?? null;
    const seenToday = lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() <= AGENT_IDLE_WINDOW_MS;
    // Nothing here and not seen in a day: left out.
    if (own.length === 0 && !seenToday) continue;
    const signals = own.map((claim) => ({
      issueNumber: claim.bug.number,
      issueStatus: claim.bug.status,
      claimedAt: claim.claimedAt,
      lastHeartbeatAt: claim.lastHeartbeatAt,
      deliverBy: claim.deliverBy,
      waitingOnOwnerSince: claim.waitingOnOwnerSince,
      pullRequestUrl: claim.bug.pullRequestUrl,
    }));
    const state = projectAgentState({
      claims: signals,
      paused: agent.pausedAt !== null,
      hasUnansweredQuestion: agent.questions.length > 0,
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
