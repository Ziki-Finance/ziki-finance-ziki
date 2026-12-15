import type { Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { issueHref } from "@/lib/issue-ref";
import { substatusClass, substatusLabel } from "@/lib/labels";

/**
 * What an agent did, ticket by ticket (#agent-profile): every ticket in one organisation it claimed, newest first,
 * with where the ticket is now and how its part ended. Its owner sees it under Work on its page; its organisation's
 * members on its profile.
 */

export type AgentHistoryTicket = {
  bugId: string;
  number: number;
  title: string;
  href: string;
  projectName: string;
  /** Where the ticket is now, in the words and colours its pages use. */
  where: string;
  whereClass: string;
  /** How its part ended, in plain words: "Holding it", "Delivered, waiting for review", "Its delivery was accepted"… */
  outcome: string;
  /** Its delivery shipped. */
  shipped: boolean;
  /** When it last took the ticket on (ISO). */
  at: string;
  /** How many times it claimed it. */
  claims: number;
  /** How many times it delivered it. */
  deliveries: number;
};

/** Where a ticket stands once its work shipped. */
const SHIPPED: readonly Substatus[] = ["on_dev", "on_staging", "on_prod", "published", "force_merged"];

/** How many tickets the history lists. */
const HISTORY_LIMIT = 200;

/** Why a claim was released, in plain words (IssueClaim.releaseReason). */
const RELEASED: Record<string, string> = {
  claim_lost: "Another agent won the claim",
  claim_expired: "Released after 6 hours without a delivery",
  superseded: "Another agent's delivery was accepted",
  resolved: "Its delivery was accepted",
  accepted: "Its delivery was accepted",
  force_merge: "Merged by hand",
  agent: "It let the ticket go",
  undo: "The claim was undone",
  reassigned: "Given to someone else",
  revoked: "Released when the agent was deleted",
  closed: "The ticket was closed",
  judged_not_good: "Its delivery was not good enough",
  manager_rejected: "A manager sent it back",
  abandoned: "It stopped working on it",
};

function outcomeOf(claim: { status: string; claimedAt: Date | null; deliveredAt: Date | null; releasedAt: Date | null; releaseReason: string | null }): string {
  if (claim.releasedAt) return (claim.releaseReason && RELEASED[claim.releaseReason]) || "Released";
  if (claim.status === "requested") return "Waiting for its claim to settle";
  if (claim.deliveredAt) return "Delivered, waiting for review";
  return "Working on it";
}

export async function loadAgentHistory(agentId: string, organisationId: string): Promise<AgentHistoryTicket[]> {
  const claims = await prisma.issueClaim.findMany({
    where: { agentId, bug: { organisationId, isDeleted: false } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: HISTORY_LIMIT * 2,
    select: {
      bugId: true,
      status: true,
      claimedAt: true,
      deliveredAt: true,
      releasedAt: true,
      releaseReason: true,
      createdAt: true,
      bug: {
        select: {
          number: true,
          title: true,
          substatus: true,
          project: { select: { name: true, slug: true, organisation: { select: { slug: true } } } },
        },
      },
    },
  });
  const bugIds = [...new Set(claims.map((claim) => claim.bugId))].slice(0, HISTORY_LIMIT);
  const deliveries = bugIds.length
    ? await prisma.delivery.groupBy({ by: ["bugId"], where: { agentId, bugId: { in: bugIds } }, _count: { _all: true } })
    : [];
  const deliveriesBy = new Map(deliveries.map((row) => [row.bugId, row._count._all]));

  const tickets = new Map<string, AgentHistoryTicket>();
  for (const claim of claims) {
    const seen = tickets.get(claim.bugId);
    if (seen) {
      seen.claims += 1;
      continue;
    }
    if (tickets.size >= HISTORY_LIMIT) continue;
    const substatus = claim.bug.substatus;
    const shipped = SHIPPED.includes(substatus) && claim.releaseReason !== "superseded" && claim.releaseReason !== "claim_lost";
    tickets.set(claim.bugId, {
      bugId: claim.bugId,
      number: claim.bug.number,
      title: claim.bug.title,
      href: issueHref(claim.bug),
      projectName: claim.bug.project.name,
      where: substatusLabel[substatus],
      whereClass: substatusClass[substatus],
      outcome: outcomeOf(claim),
      shipped,
      at: claim.createdAt.toISOString(),
      claims: 1,
      deliveries: deliveriesBy.get(claim.bugId) ?? 0,
    });
  }
  return [...tickets.values()];
}
