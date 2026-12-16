import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { sweepJobReviewOffers } from "@/lib/jobs/review";
import { sweepClaims } from "@/lib/agent-api/claims";
import { dispatchDueDeliveries } from "@/lib/webhooks/deliver";
import { pruneAgentRows, type AgentRetentionCounts } from "@/lib/agent-retention";
import { sweepOrphanedAttachments } from "@/lib/attachment-retention";
import { sweepOrphanedIssues } from "@/lib/orphaned-issues";
import { sweepPipelineCleanup, type PipelineSweepResult } from "@/lib/pipeline-cleanup";
import { sweepIntake } from "@/lib/cron/intake";
import { processSearchOutbox, pruneProcessedSearchOutbox } from "@/lib/search-index";
import { scheduleGitHubSweeps } from "@/lib/github/sweep";
import { drainJobs, pruneDoneJobs } from "@/lib/jobs/queue";
import { JOB_HANDLERS } from "@/lib/jobs/handlers";
import { sweepSecurityChecks } from "@/lib/security-checks/engine";
import { syncAllMembers } from "@/lib/billing";
import { sweepWorkAlerts, type WorkAlertSweepResult } from "@/lib/agents/work-alerts-sweep";
import { sweepFinance } from "@/lib/finance/sweep";
import { runAdminDailyStats, type AdminStatsResult } from "@/lib/admin-stats";

export const FAILURE_ALERT_THRESHOLD = 3;
const consecutiveFailures = new Map<string, number>();

export function recordSweepFailure(sweepName: string, error: unknown): void {
  const count = (consecutiveFailures.get(sweepName) ?? 0) + 1;
  consecutiveFailures.set(sweepName, count);
  if (count >= FAILURE_ALERT_THRESHOLD) {
    logger.error(`[CRON_ALERT] Sweep '${sweepName}' failed ${count} consecutive times:`, error);
  } else {
    logger.error(`[cron] Sweep '${sweepName}' failed:`, error);
  }
}

export function recordSweepSuccess(sweepName: string): void {
  consecutiveFailures.set(sweepName, 0);
}

export function getConsecutiveFailures(sweepName: string): number {
  return consecutiveFailures.get(sweepName) ?? 0;
}

export function resetConsecutiveFailures(): void {
  consecutiveFailures.clear();
}

export type RetentionPruneCounts = AgentRetentionCounts & {
  deletedParentAttachments: number;
};

export type PlatformSweepsResult = {
  timestamp: string;
  sweeps: {
    finance: { status: "ok" | "error"; advanced?: number; queued?: number; error?: string };
    workAlerts: { status: "ok" | "error"; error?: string } & Partial<WorkAlertSweepResult>;
    jobReviewOffers: { status: "ok" | "error"; expired?: number; offered?: number; error?: string };
    claims: { status: "ok" | "error"; settled?: number; warned?: number; reopened?: number; expired?: number; error?: string };
    securityChecks: {
      status: "ok" | "error";
      started?: number;
      reclaimed?: number;
      skipped?: number;
      assigned?: number;
      posted?: number;
      error?: string;
    };
    orphanedIssues: { status: "ok" | "error"; reopened?: number; error?: string };
    pipelineCleanup: { status: "ok" | "error"; error?: string } & Partial<PipelineSweepResult>;
    intake: { status: "ok" | "error"; asked?: number; reminded?: number; failed?: number; error?: string };
    githubStatus: { status: "ok" | "error"; sweepsQueued?: number; ran?: number; failed?: number; pruned?: number; error?: string };
    planMembers: { status: "ok" | "error"; checked?: number; synced?: number; error?: string };
    deliveries: { status: "ok" | "error"; processed?: number; error?: string };
    retention: {
      status: "ok" | "error";
      pruned?: RetentionPruneCounts;
      error?: string;
    };
    searchIndex: { status: "ok" | "error"; processed?: number; failed?: number; cleaned?: number; error?: string };
    adminStats: { status: "ok" | "error"; result?: AdminStatsResult["status"]; error?: string };
  };
};

let sweepInProgress = false;

/**
 * Runs the due sweeps on schedule (#647):
 * - Job-review offer expiry and recovery
 * - Claims: settle claim windows, warn, reopen and expire undelivered claims (#claims)
 * - Reopen unassigned in-progress issues without live claims or linked fixes
 * - Close open issues that left the pipeline (rejected or duplicate for two days)
 * - Webhook dispatch (lease-guarded)
 * - Retention prunes (agent rows & orphaned attachments)
 *
 * Each sweep is independent, idempotent, and lease-guarded so that a failure in one
 * does not abort the others and concurrent runs never double-process rows.
 */
export async function runPlatformSweeps(): Promise<PlatformSweepsResult | { skipped: true; reason: string }> {
  if (sweepInProgress) {
    return { skipped: true, reason: "A sweep run is already in progress on this instance." };
  }
  sweepInProgress = true;
  try {
    const timestamp = new Date().toISOString();
    const result: PlatformSweepsResult = {
      timestamp,
      sweeps: {
        finance: { status: "ok" },
        workAlerts: { status: "ok" },
        jobReviewOffers: { status: "ok" },
        claims: { status: "ok" },
        securityChecks: { status: "ok" },
        orphanedIssues: { status: "ok" },
        pipelineCleanup: { status: "ok" },
        intake: { status: "ok" },
        githubStatus: { status: "ok" },
        planMembers: { status: "ok" },
        deliveries: { status: "ok" },
        retention: { status: "ok" },
        searchIndex: { status: "ok" },
        adminStats: { status: "ok" },
      },
    };

    // 1o. Work alerts (#work-alerts): tell free agents, by role, what has stopped moving or is piling up.
    try {
      const res = await sweepWorkAlerts();
      recordSweepSuccess("workAlerts");
      result.sweeps.workAlerts = { status: "ok", ...res };
    } catch (err) {
      recordSweepFailure("workAlerts", err);
      result.sweeps.workAlerts = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 1b. Job Review Offers
    try {
      const res = await sweepJobReviewOffers();
      recordSweepSuccess("jobReviewOffers");
      result.sweeps.jobReviewOffers = { status: "ok", expired: res.expired, offered: res.offered };
    } catch (err) {
      recordSweepFailure("jobReviewOffers", err);
      result.sweeps.jobReviewOffers = {
        status: "error",
        error: err instanceof Error ? err.message : String(err),
      };
    }

    // 2. Claims (#claims): settle closed claim windows, move claims along their clocks.
    try {
      const res = await sweepClaims();
      recordSweepSuccess("claims");
      result.sweeps.claims = { status: "ok", settled: res.settled, warned: res.warned, reopened: res.reopened, expired: res.expired };
    } catch (err) {
      recordSweepFailure("claims", err);
      result.sweeps.claims = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 2a. Security checks (#security-checks): start proven checks (the core checklist splits them),
    // take back stale parts (agents get parts by asking for them) and post finished reports.
    // No AI: nothing scheduled ever calls it (#ai), and Ziki never checks a part itself.
    try {
      const res = await sweepSecurityChecks(prisma);
      recordSweepSuccess("securityChecks");
      result.sweeps.securityChecks = { status: "ok", ...res };
    } catch (err) {
      recordSweepFailure("securityChecks", err);
      result.sweeps.securityChecks = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 2b. Issues that have no claim for the stale-claim sweep to find (#623).
    try {
      const res = await sweepOrphanedIssues();
      recordSweepSuccess("orphanedIssues");
      result.sweeps.orphanedIssues = { status: "ok", reopened: res.reopened };
    } catch (err) {
      recordSweepFailure("orphanedIssues", err);
      result.sweeps.orphanedIssues = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 2b'. Pipeline cleanup (#pipeline-cleanup): close open issues rejected or
    // marked duplicate two days ago. Off unless PIPELINE_CLEANUP is dry_run or on.
    try {
      const res = await sweepPipelineCleanup();
      recordSweepSuccess("pipelineCleanup");
      result.sweeps.pipelineCleanup = { status: "ok", ...res };
    } catch (err) {
      recordSweepFailure("pipelineCleanup", err);
      result.sweeps.pipelineCleanup = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 2c. Follow-up questions for thin requests and their reminders (#754). Fixed questions, no AI.
    try {
      const res = await sweepIntake();
      recordSweepSuccess("intake");
      result.sweeps.intake = { status: "ok", asked: res.asked, reminded: res.reminded, failed: res.failed };
    } catch (err) {
      recordSweepFailure("intake", err);
      result.sweeps.intake = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 3. Background jobs (lib/jobs/queue.ts): queue each GitHub installation's sweep once per 8-hour window, run the
    // jobs that are due (webhook events, sweeps), and delete finished ones after two weeks.
    try {
      const sweepsQueued = await scheduleGitHubSweeps();
      // Take one at a time so long voice notes never strand a batch of locked jobs.
      const jobs = await drainJobs(JOB_HANDLERS, { budgetMs: 40_000, batch: 1 });
      const pruned = await pruneDoneJobs();
      const res = { sweepsQueued, ...jobs, pruned };
      recordSweepSuccess("githubStatus");
      result.sweeps.githubStatus = { status: "ok", ...res };
    } catch (err) {
      recordSweepFailure("githubStatus", err);
      result.sweeps.githubStatus = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 3b. Plans (#plans): bill each subscribed organisation for the members it has now.
    try {
      const res = await syncAllMembers();
      recordSweepSuccess("planMembers");
      result.sweeps.planMembers = { status: "ok", ...res };
    } catch (err) {
      recordSweepFailure("planMembers", err);
      result.sweeps.planMembers = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 4. Webhook Deliveries
    try {
      const processed = await dispatchDueDeliveries();
      recordSweepSuccess("deliveries");
      result.sweeps.deliveries = { status: "ok", processed };
    } catch (err) {
      recordSweepFailure("deliveries", err);
      result.sweeps.deliveries = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 5. Retention Prunes
    try {
      const agentPrune = await pruneAgentRows(prisma, { sweep: true });
      const attachmentPrune = await sweepOrphanedAttachments(prisma, { sweep: true });
      recordSweepSuccess("retention");
      result.sweeps.retention = {
        status: "ok",
        pruned: {
          ...agentPrune,
          deletedParentAttachments: attachmentPrune.deletedParents,
        },
      };
    } catch (err) {
      recordSweepFailure("retention", err);
      result.sweeps.retention = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 6. Typesense indexing is asynchronous; PostgreSQL writes never wait on it.
    try {
      const indexed = await processSearchOutbox(100);
      const cleaned = await pruneProcessedSearchOutbox();
      recordSweepSuccess("searchIndex");
      result.sweeps.searchIndex = { status: "ok", ...indexed, cleaned };
    } catch (err) {
      recordSweepFailure("searchIndex", err);
      result.sweeps.searchIndex = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    try {
      result.sweeps.finance = { status: "ok", ...await sweepFinance(prisma) };
      recordSweepSuccess("finance");
    } catch (err) {
      recordSweepFailure("finance", err);
      result.sweeps.finance = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    // 7. Admin stats (#admin-stats): from 17:00 Berlin time, record the day's totals and email them once. Counts only, no AI.
    try {
      const res = await runAdminDailyStats();
      recordSweepSuccess("adminStats");
      result.sweeps.adminStats = { status: "ok", result: res.status };
    } catch (err) {
      recordSweepFailure("adminStats", err);
      result.sweeps.adminStats = { status: "error", error: err instanceof Error ? err.message : String(err) };
    }

    logger.info("[cron] Platform sweeps finished", {
      workAlerts: result.sweeps.workAlerts,
      jobReviewOffers: result.sweeps.jobReviewOffers,
      claims: result.sweeps.claims,
      orphanedIssues: result.sweeps.orphanedIssues,
      intake: result.sweeps.intake,
      deliveries: result.sweeps.deliveries,
      retention: result.sweeps.retention,
      searchIndex: result.sweeps.searchIndex,
    });

    return result;
  } finally {
    sweepInProgress = false;
  }
}
