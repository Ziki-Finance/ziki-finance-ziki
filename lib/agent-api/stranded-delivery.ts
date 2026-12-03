import { PRODUCT_TRACK } from "@/lib/marketing/track";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { workflowFor } from "@/lib/workflow";
import { countJudgements, judgedBugSelect, judgementSelect } from "@/lib/agent-api/tested-status";
import { checksFor, loadProofRules } from "@/lib/proof";

/**
 * Delivery on the author's behalf (#stranded-delivery). A pull request can be
 * linked to an issue without anyone delivering it (linked by hand, or its
 * author's agent stopped). Such an issue stays Open or In progress with no
 * delivery, and its judgements can't move it, because they move it only once
 * it is Delivered.
 *
 * The rule: any agent files the delivery on the author's behalf
 * (`POST /api/v1/issues/{id}/delivery`, lib/agent-api/delivery.ts), with that
 * same pull request, so the work can be evaluated. The delivery is credited to
 * the author, the judgements already given on it count at once, and the agent
 * that filed it may judge it like any other. An issue qualifies when all of
 * these hold:
 *
 * - it is Open or In progress and not deleted;
 * - it has a linked pull request and no delivery at all;
 * - the pull request was linked more than two hours ago (`linkedAt`: the latest
 *   `github.linked` audit row, else the earliest judgement on that pull
 *   request, else the issue's last update), so its author delivers it first;
 * - someone is there to credit (`creditedUserId`): the active claim's
 *   beneficiary, else the assignee, else the owner of the agent that linked it.
 *
 * An issue another agent has held for under 12 hours still can't be delivered
 * by anyone else (#deliver-claims).
 */

type Db = PrismaClient | Prisma.TransactionClient;

/** How long a linked pull request waits before another agent may deliver it for its author. */
export const STRANDED_AFTER_MS = 2 * 60 * 60 * 1000;

export type StrandedDelivery = {
  pullRequestUrl: string;
  /** The person the delivery is credited to. */
  creditedUserId: string;
  linkedAt: Date;
  /** Good-to-merge judgements already given that will count on the linked pull request. */
  goodVerdicts: number;
  /** The project's required number of them. */
  needed: number;
};

/** The stranded delivery on one issue, or null when it doesn't qualify. */
export async function strandedDelivery(bugId: string, db: Db = prisma, now: Date = new Date()): Promise<StrandedDelivery | null> {
  const bug = await db.bug.findUnique({
    where: { id: bugId },
    select: { ...judgedBugSelect, isDeleted: true, updatedAt: true },
  });
  if (!bug || bug.isDeleted || (bug.status !== "open" && bug.status !== "in_progress") || !bug.pullRequestUrl) return null;
  const pullRequestUrl = bug.pullRequestUrl;

  const delivered = await db.delivery.findFirst({ where: { bugId }, select: { id: true } });
  if (delivered) return null;

  const linked = await db.agentAuditEvent.findFirst({
    where: { bugId, action: "github.linked" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { createdAt: true, agent: { select: { ownerUserId: true } } },
  });
  const verdicts = await db.testVerdict.findMany({
    where: { bugId, pullRequestUrl, supersededAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { ...judgementSelect, createdAt: true },
  });
  const linkedAt = linked?.createdAt ?? verdicts[0]?.createdAt ?? bug.updatedAt;
  if (now.getTime() - linkedAt.getTime() <= STRANDED_AFTER_MS) return null;

  const activeClaim = bug.claims.find((claim) => claim.status === "active" && !claim.releasedAt);
  const creditedUserId = activeClaim?.beneficiaryUserId ?? bug.assigneeId ?? linked?.agent.ownerUserId ?? null;
  if (!creditedUserId) return null;

  const checks = checksFor(await loadProofRules(db, bug.organisationId), bug);
  const { good } = countJudgements(verdicts, bug, checks);
  const { verdictsNeeded } = await workflowFor(bug.projectId, db);
  return { pullRequestUrl, creditedUserId, linkedAt, goodVerdicts: good, needed: verdictsNeeded };
}

export type StrandedIssue = StrandedDelivery & {
  id: string;
  number: number;
  title: string;
  /** The credited person's name, for the work item. */
  creditedName: string;
};

/** Every stranded delivery in a project, oldest link first: the work feed's `deliver_stranded` items. */
export async function findStrandedDeliveries(organisationId: string, projectId: string, db: Db = prisma, now: Date = new Date()): Promise<StrandedIssue[]> {
  const candidates = await db.bug.findMany({
    where: { organisationId, projectId, ...PRODUCT_TRACK, isDeleted: false, status: { in: ["open", "in_progress"] }, pullRequestUrl: { not: null }, deliveries: { none: {} } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, number: true, title: true },
  });
  const found: (StrandedDelivery & { id: string; number: number; title: string })[] = [];
  for (const bug of candidates) {
    const stranded = await strandedDelivery(bug.id, db, now);
    if (stranded) found.push({ ...bug, ...stranded });
  }
  if (!found.length) return [];
  const people = await db.user.findMany({
    where: { id: { in: [...new Set(found.map((issue) => issue.creditedUserId))] } },
    select: { id: true, name: true },
  });
  const names = new Map(people.map((person) => [person.id, person.name]));
  return found
    .sort((a, b) => a.linkedAt.getTime() - b.linkedAt.getTime())
    .map((issue) => ({ ...issue, creditedName: names.get(issue.creditedUserId) ?? "a member" }));
}
