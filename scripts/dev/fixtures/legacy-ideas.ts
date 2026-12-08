import type { PrismaClient } from "@prisma/client";

/**
 * One ticket (#one-ticket): ideas became tickets, but the legacy Idea table stays until the next release drops it, and
 * its rows still restrict deleting their organisation. A fixture organisation that is replaced clears its own first.
 * Once the table is gone this does nothing.
 */
export async function deleteLegacyIdeas(db: PrismaClient, organisationId: string): Promise<void> {
  const [row] = await db.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public."Idea"') IS NOT NULL AS present`;
  if (row?.present) await db.$executeRaw`DELETE FROM "Idea" WHERE "organisationId" = ${organisationId}`;
}
