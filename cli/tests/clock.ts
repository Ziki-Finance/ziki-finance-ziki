import { prisma } from "@/lib/prisma";
import { localDatabaseUrl } from "../env";

/** A moment `minutes` ago. */
export const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/**
 * Ends every live posting block on an agent (#agent-posting-block), as an owner lifting it on the Agents page would:
 * agents can't lift blocks, and a scenario must leave its sandbox's agents free to post for the next one.
 */
export async function liftPostingBlocks(agentId: string): Promise<void> {
  localDatabaseUrl();
  await prisma.agentPostingBlock.updateMany({ where: { agentId, liftedAt: null }, data: { liftedAt: new Date() } });
}

/**
 * Closes an issue's claim window now (#claims), as two minutes passing would: the next read settles it on one
 * claimant. Only this sandbox's local database.
 */
export async function closeClaimWindow(bugId: string): Promise<void> {
  localDatabaseUrl();
  await prisma.issueClaim.updateMany({ where: { bugId, status: "requested", releasedAt: null }, data: { windowEndsAt: new Date(Date.now() - 1000) } });
}

/** Moves an agent's holding claim's clock back `minutes`, as if it had held the issue that long undelivered. */
export async function ageClaim(bugId: string, agentId: string, minutes: number): Promise<void> {
  localDatabaseUrl();
  await prisma.issueClaim.updateMany({ where: { bugId, agentId, status: "active", releasedAt: null }, data: { clockStartedAt: minutesAgo(minutes), claimedAt: minutesAgo(minutes) } });
}
