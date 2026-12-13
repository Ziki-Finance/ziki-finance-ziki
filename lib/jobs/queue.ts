import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * The background job queue (docs/plans/github-pull-request-sync.md, section 1), kept in Postgres (`BackgroundJob`).
 *
 * The in-process loop (lib/cron/runner.ts, once a minute) drains it, and a webhook drains its own job at once after
 * answering GitHub. Jobs are plain data with a handler per kind (lib/jobs/handlers.ts), so nothing here depends on
 * where it runs: a separate worker could drain the same table later, and `FOR UPDATE SKIP LOCKED` keeps two drains
 * from taking the same job.
 *
 * - `enqueue` adds a job once per (kind, key); a repeat is ignored.
 * - A failed attempt runs again later, with growing gaps (`retryDelayMs`); after `MAX_ATTEMPTS` it stops, keeping its
 *   last error.
 * - A run that died holding a job (a restart mid-run) leaves it locked; it is taken again after `STALE_LOCK_MS`.
 * - Finished jobs are deleted after `KEEP_DONE_MS`.
 */

export const MAX_ATTEMPTS = 8;
export const STALE_LOCK_MS = 10 * 60_000;
export const KEEP_DONE_MS = 14 * 24 * 60 * 60_000;

export type JobKind = "github.event" | "github.sweep" | "github.merge-recheck" | "github.file-list" | "audio.transcribe";
export type ClaimedJob = { id: string; kind: string; key: string; payload: Prisma.JsonValue; attempts: number };
export type JobHandler = (payload: Prisma.JsonValue, attempt: number) => Promise<void>;

/** How long after a failed attempt the job runs again: 1, 2, 4 … minutes, at most 6 hours. Pure: tested on its own. */
export function retryDelayMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 6 * 60 * 60_000);
}

/** Queue `kind` once for `key`. Returns false when it was already queued. */
export async function enqueue(kind: JobKind, key: string, payload: Prisma.InputJsonValue, runAt: Date = new Date(), db: Pick<Prisma.TransactionClient, "backgroundJob"> = prisma): Promise<boolean> {
  const created = await db.backgroundJob.createMany({ data: [{ kind, key, payload, runAt }], skipDuplicates: true });
  return created.count === 1;
}

/** Take up to `limit` due jobs (of `kinds`, or any), oldest first, locking them for this run. */
async function claim(limit: number, kinds: readonly JobKind[] | null): Promise<ClaimedJob[]> {
  const staleBefore = new Date(Date.now() - STALE_LOCK_MS);
  const kindFilter = kinds ? kinds : null;
  return prisma.$queryRaw<ClaimedJob[]>`
    UPDATE "BackgroundJob" SET "lockedAt" = NOW(), "attempts" = "attempts" + 1
    WHERE "id" IN (
      SELECT "id" FROM "BackgroundJob"
      WHERE "doneAt" IS NULL AND "runAt" <= NOW()
        AND ("lockedAt" IS NULL OR "lockedAt" < ${staleBefore})
        AND (${kindFilter}::text[] IS NULL OR "kind" = ANY(${kindFilter}::text[]))
      ORDER BY "runAt"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "kind", "key", "payload", "attempts"`;
}

async function finish(job: ClaimedJob, error: unknown | null): Promise<void> {
  if (error === null) {
    await prisma.backgroundJob.update({ where: { id: job.id }, data: { doneAt: new Date(), lockedAt: null, lastError: null } });
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  const gaveUp = job.attempts >= MAX_ATTEMPTS;
  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: {
      lockedAt: null,
      lastError: message.slice(0, 2000),
      ...(gaveUp ? { doneAt: new Date() } : { runAt: new Date(Date.now() + retryDelayMs(job.attempts)) }),
    },
  });
  if (gaveUp) console.error(`[jobs] ${job.kind} ${job.key} gave up after ${job.attempts} attempts: ${message}`);
}

/**
 * Run due jobs until none are left or `budgetMs` has passed. Returns how many ran, failed and are still waiting
 * because the budget ran out.
 */
export async function drainJobs(
  handlers: Record<string, JobHandler>,
  options: { budgetMs: number; kinds?: readonly JobKind[]; batch?: number } = { budgetMs: 30_000 },
): Promise<{ ran: number; failed: number }> {
  const deadline = Date.now() + options.budgetMs;
  let ran = 0;
  let failed = 0;
  while (Date.now() < deadline) {
    const jobs = await claim(options.batch ?? 10, options.kinds ?? null);
    if (jobs.length === 0) break;
    for (const job of jobs) {
      const handler = handlers[job.kind];
      try {
        if (!handler) throw new Error(`No handler for job kind ${job.kind}.`);
        await handler(job.payload, job.attempts);
        await finish(job, null);
        ran++;
      } catch (error) {
        await finish(job, error);
        failed++;
      }
    }
  }
  return { ran, failed };
}

/** Delete finished jobs older than `KEEP_DONE_MS`. */
export async function pruneDoneJobs(): Promise<number> {
  const removed = await prisma.backgroundJob.deleteMany({ where: { doneAt: { lt: new Date(Date.now() - KEEP_DONE_MS) } } });
  return removed.count;
}
