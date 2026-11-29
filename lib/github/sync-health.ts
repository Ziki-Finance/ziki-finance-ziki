import "server-only";
import { prisma } from "@/lib/prisma";

/**
 * How GitHub sync is doing, for /api/health (docs/plans/github-pull-request-sync.md, section 9): when GitHub last sent
 * a webhook event, and when a sweep last finished. A webhook time that stops moving while pull requests change means
 * GitHub can't reach Ziki; a sweep time older than about 8 hours means the background loop isn't sweeping.
 */
export type GitHubSyncHealth = {
  /** When the last webhook event arrived from GitHub. */
  lastWebhookAt: string | null;
  /** When the last installation sweep finished without an error. */
  lastSweepAt: string | null;
};

export type GitHubSyncDetails = GitHubSyncHealth & {
  /** Jobs due or waiting to run again. */
  waitingJobs: number;
  /** Jobs that gave up after their last attempt in the past 14 days. */
  failedJobs: number;
  /** The newest sweep error, if the last sweep failed. */
  lastSweepError: string | null;
};

export async function githubSyncHealth(): Promise<GitHubSyncHealth> {
  const [webhook, sweep] = await Promise.all([
    prisma.backgroundJob.findFirst({ where: { kind: "github.event" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.backgroundJob.findFirst({ where: { kind: "github.sweep", doneAt: { not: null }, lastError: null }, orderBy: { doneAt: "desc" }, select: { doneAt: true } }),
  ]);
  return { lastWebhookAt: webhook?.createdAt.toISOString() ?? null, lastSweepAt: sweep?.doneAt?.toISOString() ?? null };
}

export async function githubSyncDetails(): Promise<GitHubSyncDetails> {
  const [health, waitingJobs, failedJobs, lastSweep] = await Promise.all([
    githubSyncHealth(),
    prisma.backgroundJob.count({ where: { doneAt: null } }),
    prisma.backgroundJob.count({ where: { doneAt: { not: null }, lastError: { not: null } } }),
    prisma.backgroundJob.findFirst({ where: { kind: "github.sweep", lastError: { not: null } }, orderBy: { createdAt: "desc" }, select: { lastError: true, createdAt: true } }),
  ]);
  const lastErrorIsNewest = lastSweep && (!health.lastSweepAt || lastSweep.createdAt.toISOString() > health.lastSweepAt);
  return { ...health, waitingJobs, failedJobs, lastSweepError: lastErrorIsNewest ? lastSweep.lastError : null };
}
