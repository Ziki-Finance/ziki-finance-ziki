import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * #1664: one pull request delivered for several tickets at once. Each ticket keeps its own delivery (its claim, its
 * payout), and the deliveries of one call share a `bundleId`. While a ticket's linked pull request is still the one
 * delivered together, judgements on it count on every ticket it covers, and merging and resolving reach all of them
 * (GitHub events sync every ticket linked to the pull request).
 */

type Db = PrismaClient | Prisma.TransactionClient;

/** Most tickets one delivery may cover, the ticket it is sent on included. */
export const MAX_BUNDLE_TICKETS = 10;

/**
 * The other tickets the ticket's current pull request was delivered for, in the same delivery, that still link that
 * pull request or none (sent back). Empty when it was delivered for this ticket alone.
 */
export async function coveredTogether(db: Db, bugId: string, pullRequestUrl: string | null): Promise<string[]> {
  if (!pullRequestUrl) return [];
  const own = await db.delivery.findMany({
    where: { bugId, pullRequestUrl, bundleId: { not: null } },
    select: { bundleId: true },
  });
  const bundleIds = [...new Set(own.map((row) => row.bundleId).filter((id): id is string => Boolean(id)))];
  if (bundleIds.length === 0) return [];
  const siblings = await db.delivery.findMany({
    where: {
      bundleId: { in: bundleIds },
      pullRequestUrl,
      bugId: { not: bugId },
      // A ticket sent back has no pull request linked until it is delivered again: the judgements given on it still
      // count on the others. One delivered with another pull request has left the delivery.
      bug: { isDeleted: false, OR: [{ pullRequestUrl }, { pullRequestUrl: null }] },
    },
    select: { bugId: true },
  });
  return [...new Set(siblings.map((row) => row.bugId))];
}

export type CoveredTicket = { issueId: string; number: number; title: string; note: string | null };

/** For each delivery in a bundle: the other tickets it covers, with the line the deliverer wrote for each. */
export async function bundleTickets(db: Db, bundleIds: string[]): Promise<Map<string, (CoveredTicket & { deliveryBugId: string })[]>> {
  const byBundle = new Map<string, (CoveredTicket & { deliveryBugId: string })[]>();
  const ids = [...new Set(bundleIds)];
  if (ids.length === 0) return byBundle;
  const rows = await db.delivery.findMany({
    where: { bundleId: { in: ids }, bug: { isDeleted: false } },
    select: { bundleId: true, bundleNote: true, bugId: true, bug: { select: { number: true, title: true } } },
    orderBy: { bug: { number: "asc" } },
  });
  for (const row of rows) {
    if (!row.bundleId) continue;
    const list = byBundle.get(row.bundleId) ?? [];
    list.push({ issueId: row.bugId, deliveryBugId: row.bugId, number: row.bug.number, title: row.bug.title, note: row.bundleNote });
    byBundle.set(row.bundleId, list);
  }
  return byBundle;
}
