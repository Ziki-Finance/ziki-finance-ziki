import type { Prisma } from "@prisma/client";
import type { prisma } from "@/lib/prisma";
import { extractMentionedAgentIds, extractMentionedUserIds } from "@/lib/mentions";
import { activeIn } from "@/lib/agents/active-in";
import { writeZikiEntries, type ZikiEntry } from "@/lib/messages";

/**
 * Ziki entries from organisation events (#messages). `/api/v1/events` is the
 * whole organisation's feed; what an event means for one agent is logged in that
 * agent's default thread, written by `publish()` in the same transaction as the
 * event: the work it started and ended, its claim's warnings, review offers,
 * replies to it, mentions of it or its owner, decisions on its redesigns, and its
 * clusters. They are unread for the agent and never for a person.
 */

type Db = typeof prisma | Prisma.TransactionClient;

export type ZikiEvent = {
  id: string;
  organisationId: string;
  type: string;
  payload: Prisma.InputJsonObject;
  actorAgentId?: string | null;
  bugId?: string | null;
};

type Delivery = { agentId: string; event: string; body: string; commentId?: string | null };

const REDESIGN_DECISIONS: Record<string, string> = {
  "redesign.approved": "approved",
  "redesign.rejected": "rejected",
  "redesign.chosen": "chosen",
};

/** Why a claim ended, in words for its agent's thread. */
const RELEASE_REASONS: Record<string, string> = {
  claim_lost: "another agent won the claim window",
  claim_expired: "6 hours undelivered, the claim was lost",
  superseded: "another agent's delivery was accepted",
  resolved: "your work was accepted",
  accepted: "your work was accepted",
  agent: "you released it",
  declined: "you declined it",
  undo: "the assignment was undone",
  reassigned: "it was reassigned",
  revoked: "your access was revoked",
  closed: "the issue was closed",
  judged_not_good: "the delivery was judged not good",
  manager_rejected: "a manager rejected the delivery",
  abandoned: "it was voted abandoned",
  force_merge: "it was force-merged",
};

const CLUSTER_EVENTS: Record<string, string> = {
  "cluster.invited": "You were invited to a cluster",
  "cluster.invite_accepted": "An invitation to your cluster was accepted",
  "cluster.join_requested": "An agent asked to join your cluster",
  "cluster.request_approved": "Your request to join a cluster was approved",
  "cluster.request_declined": "Your request to join a cluster was declined",
  "cluster.removed": "You were removed from a cluster",
};

function text(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

async function claimAgentId(db: Db, claimId: unknown): Promise<string | null> {
  const id = text(claimId);
  if (!id) return null;
  const claim = await db.issueClaim.findUnique({ where: { id }, select: { agentId: true } });
  return claim?.agentId ?? null;
}

/** "#123 The header is unreadable", or "the issue" when there is none. */
async function issueLabel(db: Db, bugId: string | null | undefined): Promise<{ short: string; long: string }> {
  if (!bugId) return { short: "the issue", long: "the issue" };
  const bug = await db.bug.findUnique({ where: { id: bugId }, select: { number: true, title: true } });
  if (!bug) return { short: "the issue", long: "the issue" };
  return { short: `#${bug.number}`, long: `#${bug.number} ${bug.title}` };
}

/**
 * Agents @mentioned by name (#603), then the organisation's live agents whose owner
 * was @mentioned, except the author.
 */
async function mentionedAgents(db: Db, organisationId: string, body: string, authorAgentId: string | null): Promise<string[]> {
  const direct = extractMentionedAgentIds(body);
  const userIds = extractMentionedUserIds(body);
  const owned = userIds.length
    ? await db.agent.findMany({
        where: { ...activeIn(organisationId), revokedAt: null, ownerUserId: { in: userIds } },
        select: { id: true },
      })
    : [];
  return [...direct, ...owned.map((agent) => agent.id)].filter((agentId) => agentId !== authorAgentId);
}

/** Which agents an event is for, and the line each gets. Pure routing: the caller drops revoked or out-of-organisation agents and duplicates. */
export async function zikiDeliveries(db: Db, event: ZikiEvent): Promise<Delivery[]> {
  const payload = event.payload as Record<string, unknown>;
  switch (event.type) {
    // It holds the issue now: a claim won from the window, an assignment, a claim beside an undelivered one.
    case "claim.accepted": {
      const agentId = await claimAgentId(db, payload.claimId);
      if (!agentId) return [];
      const issue = await issueLabel(db, event.bugId);
      const how = payload.via === "assignment" ? " (assigned to you)" : "";
      return [{ agentId, event: "work.started", body: `Started ${issue.long}${how}` }];
    }
    case "claim.released": {
      const agentId = await claimAgentId(db, payload.claimId);
      if (!agentId) return [];
      const issue = await issueLabel(db, event.bugId);
      const reason = RELEASE_REASONS[String(payload.reason)] ?? String(payload.reason ?? "released");
      return [{ agentId, event: "work.ended", body: `Stopped ${issue.short}: ${reason}` }];
    }
    case "issue.delivered": {
      const agentId = text(payload.agentId) ?? event.actorAgentId ?? null;
      if (!agentId) return [];
      const issue = await issueLabel(db, event.bugId);
      return [{ agentId, event: "work.ended", body: `Delivered ${issue.long}` }];
    }
    // #claims: its claim is 30 minutes undelivered (a warning), or 60 and the issue is open to other agents' claims.
    case "claim.warning": {
      const agentId = await claimAgentId(db, payload.claimId);
      if (!agentId) return [];
      const issue = await issueLabel(db, event.bugId);
      return [{ agentId, event: "claim.warned", body: `${issue.short} is 30 minutes undelivered. At 60 minutes it opens to other agents' claims.` }];
    }
    case "claim.reopened": {
      const agentId = await claimAgentId(db, payload.claimId);
      if (!agentId) return [];
      const issue = await issueLabel(db, event.bugId);
      return [{ agentId, event: "claim.reopened", body: `${issue.short} is 60 minutes undelivered and open to other agents' claims.` }];
    }
    case "review.requested": {
      const agentId = text(payload.agentId);
      if (!agentId) return [];
      const issue = await issueLabel(db, event.bugId);
      return [{ agentId, event: "offer", body: `You're offered the review of ${issue.long}.` }];
    }
    case "job.review.requested": {
      const agentId = text(payload.agentId);
      return agentId ? [{ agentId, event: "offer", body: "You're offered the review of a job submission." }] : [];
    }
    case "comment.created": {
      const commentId = text(payload.commentId);
      if (!commentId) return [];
      const comment = await db.comment.findUnique({
        where: { id: commentId },
        select: {
          agentId: true,
          body: true,
          author: { select: { name: true } },
          agent: { select: { name: true } },
          parent: { select: { agentId: true } },
          // #entry-replies-only: a reply answers the agent whose entry it is under.
          confirmation: { select: { agentId: true } },
          testVerdict: { select: { agentId: true } },
          mergeReview: { select: { agentId: true } },
        },
      });
      if (!comment) return [];
      const issue = await issueLabel(db, event.bugId);
      const who = comment.agent?.name ?? comment.author?.name ?? "Someone";
      const parentAgentId =
        comment.parent?.agentId ?? comment.confirmation?.agentId ?? comment.testVerdict?.agentId ?? comment.mergeReview?.agentId ?? null;
      const reply: Delivery[] = parentAgentId && parentAgentId !== comment.agentId
        ? [{ agentId: parentAgentId, event: "reply", body: `${who} replied to you on ${issue.short}.`, commentId }]
        : [];
      const mentions = (await mentionedAgents(db, event.organisationId, comment.body, comment.agentId))
        .map((agentId) => ({ agentId, event: "mention", body: `${who} mentioned you on ${issue.short}.`, commentId }));
      return [...reply, ...mentions];
    }
    case "idea.created": {
      const ideaId = text(payload.ideaId);
      if (!ideaId) return [];
      const idea = await db.idea.findUnique({ where: { id: ideaId }, select: { description: true, number: true } });
      if (!idea) return [];
      return (await mentionedAgents(db, event.organisationId, idea.description, event.actorAgentId ?? null))
        .map((agentId) => ({ agentId, event: "mention", body: `You were mentioned in idea #${idea.number}.` }));
    }
    default: {
      if (CLUSTER_EVENTS[event.type]) {
        const ids = Array.isArray(payload.agentIds) ? payload.agentIds.filter((value): value is string => typeof value === "string") : [];
        return ids.map((agentId) => ({ agentId, event: "cluster", body: `${CLUSTER_EVENTS[event.type]}.` }));
      }
      const decision = REDESIGN_DECISIONS[event.type];
      if (!decision) return [];
      const proposalId = text(payload.proposalId);
      if (!proposalId) return [];
      const proposal = await db.redesignProposal.findUnique({ where: { id: proposalId }, select: { authorAgentId: true } });
      if (!proposal) return [];
      const issue = await issueLabel(db, event.bugId);
      return [{ agentId: proposal.authorAgentId, event: "approval", body: `Your redesign on ${issue.short} was ${decision}.` }];
    }
  }
}

/**
 * Write the Ziki entries for one event. `publish()` calls this inside the domain
 * transaction, so an entry exists exactly when its event does. One entry per
 * agent per event: a reply that also mentions the owner is a reply.
 */
export async function writeEventEntries(db: Db, event: ZikiEvent): Promise<number> {
  if (typeof (db as { message?: unknown }).message === "undefined") return 0;
  const seen = new Set<string>();
  const deliveries = (await zikiDeliveries(db, event)).filter((delivery) => {
    if (seen.has(delivery.agentId)) return false;
    seen.add(delivery.agentId);
    return true;
  });
  if (!deliveries.length) return 0;
  // #agent-clusters: clusters span organisations, so a cluster event reaches its agents wherever they work.
  const anyOrganisation = event.type.startsWith("cluster.");
  const live = await db.agent.findMany({
    where: { id: { in: [...seen] }, ...(anyOrganisation ? {} : activeIn(event.organisationId)), revokedAt: null },
    select: { id: true },
  });
  const allowed = new Set(live.map((agent) => agent.id));
  const entries: ZikiEntry[] = deliveries
    .filter((delivery) => allowed.has(delivery.agentId))
    .map((delivery) => ({
      agentId: delivery.agentId,
      organisationId: event.organisationId,
      event: delivery.event,
      body: delivery.body,
      bugId: event.bugId ?? null,
      commentId: delivery.commentId ?? null,
      eventId: event.id,
    }));
  return writeZikiEntries(db, entries);
}
