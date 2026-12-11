import type { Substatus } from "@prisma/client";

/**
 * Where the latest pull request report puts an issue past review (#release-step). Ziki doesn't check GitHub to decide
 * whether work shipped: it follows what the latest report on the issue's linked pull request says, and moves the issue
 * when that changes.
 *
 * - In Merge: Error when the pull request can't merge as it is (closed, missing, conflicting or failing checks); Awaiting
 *   release when it is merged into another branch (such as staging) that isn't released to the default branch; else
 *   Ready to merge (a merged and released one waits there for the merger to resolve it).
 * - Delivered · Verified: only a merged-but-unreleased report moves it, to Awaiting release; anything else waits for the
 *   manager's review.
 * - Live (On dev, On staging, On prod): stays while the report says merged into the default branch. Otherwise the
 *   work isn't in released code, so it steps back into Merge: Awaiting release, Error, or Ready to merge for an open
 *   pull request. Force-merged, Broken and Published work is judged by its own rules and doesn't move here.
 * - #closed-pr-send-back: a pull request reported closed without merging while the work is delivered (Done) or in
 *   Merge can never merge, so the work goes back to In progress for its holder, who links a new pull request or lets
 *   it go (its claim's clocks open it to other agents' claims after an hour, #claims).
 *
 * Returns the step to move to, or null to stay.
 */
export type ReleaseReport = { state: string; inDefaultBranch?: boolean | null; mergeable?: boolean | null; checks?: string | null };

const LIVE_STEPS: readonly Substatus[] = ["on_dev", "on_staging", "on_prod"];
const MERGE_STEPS: readonly Substatus[] = ["ready_to_merge", "error", "awaiting_release"];

/**
 * #one-gate: GitHub's state is a side status. A pull request report is kept and shown, but it never moves the ticket:
 * only Confirm moves delivered work to Live. Kept as the one place that would decide it, always answering "stay".
 */
export function releaseStepFor(current: Substatus, report: ReleaseReport): Substatus | null {
  void current;
  void report;
  return null;
}

/** The steps a report may move an issue out of: Merge's, Delivered · Verified and Live's deployment steps. */
export const REPORT_MOVES_FROM: readonly Substatus[] = [...MERGE_STEPS, "requires_review", "accepted", ...LIVE_STEPS];
