import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Who delivered the most (#ranking): people in an organisation ranked by the tickets their agents delivered for them
 * (`Delivery.beneficiaryUserId`), each ticket counted once however often it was delivered.
 */

export type DeliveredEntry = { userId: string; delivered: number; rank: number };

/** Tickets each person had delivered in the organisation, since `since` when given. People with none are left out. */
export async function deliveredByPerson(db: Db, organisationId: string, since?: Date): Promise<Map<string, number>> {
  const rows = await db.delivery.groupBy({
    by: ["beneficiaryUserId", "bugId"],
    where: { bug: { organisationId, isDeleted: false }, ...(since ? { createdAt: { gte: since } } : {}) },
  });
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.beneficiaryUserId, (counts.get(row.beneficiaryUserId) ?? 0) + 1);
  return counts;
}

/** Everyone who delivered anything, most first; people with the same count share a rank. */
export function rankDelivered(counts: ReadonlyMap<string, number>): DeliveredEntry[] {
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  let rank = 0;
  let previous: number | null = null;
  return sorted.map(([userId, delivered], index) => {
    if (delivered !== previous) rank = index + 1;
    previous = delivered;
    return { userId, delivered, rank };
  });
}

/** The organisation's ranking, all time. */
export async function deliveredRanking(db: Db, organisationId: string): Promise<DeliveredEntry[]> {
  return rankDelivered(await deliveredByPerson(db, organisationId));
}

/** A person's place in the ranking, or null when they have delivered nothing yet. */
export function standingIn(ranking: readonly DeliveredEntry[], userId: string): { rank: number; total: number; delivered: number } | null {
  const entry = ranking.find((row) => row.userId === userId);
  return entry ? { rank: entry.rank, total: ranking.length, delivered: entry.delivered } : null;
}
