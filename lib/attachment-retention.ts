import type { PrismaClient } from "@prisma/client";

/**
 * How long a deleted ticket keeps its attachments (#596). Deleting only
 * hides an issue and owners can restore it, so its files stay for this long and
 * come back with it; after that the sweep removes them (#658).
 */
export const DELETED_PARENT_ATTACHMENT_TTL_DAYS = 30;
export const DELETED_PARENT_ATTACHMENT_TTL_MS = DELETED_PARENT_ATTACHMENT_TTL_DAYS * 24 * 60 * 60 * 1000;

/** A deleted ticket whose attachments are past their grace period. */
function deletedBefore(cutoff: Date) {
  return { isDeleted: true, OR: [{ deletedAt: null }, { deletedAt: { lt: cutoff } }] };
}

/** How often (1 in N calls) the sweep runs when nobody asks for it outright. */
export const SITE_SWEEP_EVERY = 50;

/** Rows removed per sweep, so one request never does unbounded work. */
export const SWEEP_BATCH = 500;

type Db = Pick<PrismaClient, "attachment">;

/**
 * Storage cleanup job to purge orphaned attachments (#658):
 * 1. Attachments of a ticket deleted more than
 *    DELETED_PARENT_ATTACHMENT_TTL_MS ago (#596): until then a restore brings
 *    them back.
 * 2. Attachments whose parent comment was deleted.
 *
 * Files are stored with what they belong to (lib/call-files.ts), so there are no unattached uploads to find.
 * Runs in bounded batches to ensure predictable execution time.
 */
export async function sweepOrphanedAttachments(
  db: Db,
  options: {
    now?: Date;
    deletedParentTtlMs?: number;
    sweep?: boolean;
    batchSize?: number;
  } = {},
): Promise<{ deletedParents: number }> {
  const {
    now = new Date(),
    deletedParentTtlMs = DELETED_PARENT_ATTACHMENT_TTL_MS,
    sweep = Math.random() * SITE_SWEEP_EVERY < 1,
    batchSize = SWEEP_BATCH,
  } = options;

  if (!sweep) return { deletedParents: 0 };

  const deletedCutoff = new Date(now.getTime() - deletedParentTtlMs);
  let deletedParents = 0;

  // 1. Purge attachments of a ticket deleted longer ago than its grace
  // period. The delete re-checks it, so an issue restored in between keeps them.
  const deletedParent = { bug: deletedBefore(deletedCutoff) };
  const staleBugs = await db.attachment.findMany({
    where: deletedParent,
    select: { id: true },
    take: batchSize,
  });
  if (staleBugs.length > 0) {
    const removed = await db.attachment.deleteMany({
      where: { id: { in: staleBugs.map((row) => row.id) }, ...deletedParent },
    });
    deletedParents += removed.count;
  }

  // 2. Purge attachments whose parent comment was deleted
  const staleComments = await db.attachment.findMany({
    where: { comment: { deletedAt: { not: null } } },
    select: { id: true },
    take: batchSize,
  });
  if (staleComments.length > 0) {
    const removed = await db.attachment.deleteMany({
      where: { id: { in: staleComments.map((row) => row.id) } },
    });
    deletedParents += removed.count;
  }

  return { deletedParents };
}
