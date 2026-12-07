import type { PrismaClient } from "@prisma/client";

type LastUpdatedDb = Pick<PrismaClient, "bugActivity" | "comment" | "delivery">;

/**
 * When an issue last changed (#1640): the latest of its own row's write (a field edit or a move),
 * its history (status changes, edits, assignment), its newest comment and its newest delivery.
 * Comments and deliveries are their own rows and don't touch the issue's `updatedAt`, so each is read.
 */
export async function issueLastUpdatedAt(db: LastUpdatedDb, bugId: string, rowUpdatedAt: Date): Promise<Date> {
  const [activity, comment, delivery] = await Promise.all([
    db.bugActivity.findFirst({ where: { bugId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.comment.findFirst({ where: { bugId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, editedAt: true } }),
    db.delivery.findFirst({ where: { bugId }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
  ]);
  return latestOf([rowUpdatedAt, activity?.createdAt, comment?.createdAt, comment?.editedAt, delivery?.updatedAt]);
}

/** The latest of the given times, ignoring missing ones. */
export function latestOf(times: Array<Date | null | undefined>): Date {
  let latest: Date | null = null;
  for (const time of times) {
    if (time && (!latest || time.getTime() > latest.getTime())) latest = time;
  }
  return latest ?? new Date(0);
}
