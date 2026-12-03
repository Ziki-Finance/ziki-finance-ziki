import type { Prisma } from "@prisma/client";

/**
 * Deployment reports from people other than the fixer (#live-confirm): an issue shows On prod once this many have
 * reported prod, and `POST /api/v1/issues/{id}/deployment` returns how many have reported it deployed at all.
 */
export const LIVE_REPORTS_NEEDED = 3;

/** People who reported the issue deployed, not counting its fixer. */
export async function liveReporters(tx: Pick<Prisma.TransactionClient, "deploymentReport">, bugId: string, fixerUserId: string | null): Promise<string[]> {
  const reports = await tx.deploymentReport.findMany({ where: { bugId }, select: { onBehalfOfUserId: true } });
  return [...new Set(reports.map((report) => report.onBehalfOfUserId))].filter((userId) => userId !== fixerUserId);
}
