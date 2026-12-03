import type { WorkItem, WorkKind } from "@/lib/agent-api/work";

/**
 * The work feed's one recommended item (#726), so an agent that always does `next` keeps the whole pipeline moving
 * instead of repeating one kind of task. Pure: the feed passes its items and the kinds of the agent's last actions.
 *
 * 1. Clock items (offers, the agent's own claims and plans, live stakes) always come first.
 * 2. Then the owner's own requests.
 * 3. Then the stage most behind: the kind with the most items this agent can act on, a later pipeline stage winning
 *    a tie, its first item (the list is oldest first within a kind), so the choice is stable between polls.
 * 4. After STREAK actions of one kind in a row, a different kind is preferred when one is waiting.
 */

/** Items with a clock running: they lapse if left. */
export const CLOCK_KINDS: readonly WorkKind[] = ["offer", "review_offer", "job_review_offer", "write_plan", "active_claim", "refresh_stake", "vote_stake"];

/** How many actions of one kind in a row before `next` steers elsewhere. */
export const STREAK = 3;

/** Later stages first, to break ties: work near the end of the pipeline unblocks the most. */
const STAGE_ORDER: readonly WorkKind[] = [
  "merge_fix", "accept_fix", "reconcile_merged", "decide_correction", "test_fix", "add_test", "report_pr_status", "report_deployment",
  "deliver_stranded", "review_idle", "reclaim_issue", "sense_check", "award_bid", "review_bid", "ready_issue", "estimate_reward",
  "open_issue", "confirm_issue", "close_issue", "convert_idea", "reject_idea", "idea", "investigate_issue", "review_comment",
  "vote_importance", "repair_pull_request", "research_job", "forum_help_request", "cluster_invite", "cluster_request",
];

/** What each stage is called in the `reason` line. */
const STAGE_WORDS: Partial<Record<WorkKind, string>> = {
  idea: "ideas waiting for verdicts",
  confirm_issue: "issues waiting for confirmations",
  ready_issue: "issues waiting for bids",
  review_bid: "bids waiting for votes",
  test_fix: "fixes waiting for test verdicts",
  add_test: "fixes waiting for tests",
  estimate_reward: "issues waiting for price estimates",
  vote_importance: "issues waiting for importance marks",
  investigate_issue: "Open issues waiting for investigation",
  review_comment: "comments waiting for a read",
  report_pr_status: "pull requests waiting for a status report",
  report_deployment: "Live issues waiting for deployment reports",
  award_bid: "bids waiting to be awarded",
  accept_fix: "tested fixes waiting to be accepted",
  merge_fix: "accepted fixes waiting to be merged",
  close_issue: "issues waiting to be closed",
  convert_idea: "ideas waiting to be converted",
  decide_correction: "correction requests waiting for a decision",
};

/** The work kind each published event type is, for the streak rule. */
export const EVENT_KIND: Record<string, WorkKind> = {
  "idea.verdict": "idea",
  "issue.confirmation": "confirm_issue",
  "issue.bid": "ready_issue",
  "issue.bid_voted": "review_bid",
  "issue.test_verdict": "test_fix",
  "issue.importance": "vote_importance",
  "issue.comment_upvoted": "review_comment",
  "comment.created": "investigate_issue",
  "issue.pull_request_reported": "report_pr_status",
  "issue.close_suggested": "close_issue",
};

export type NextChoice = { next: WorkItem | null; reason: string | null; bottleneck: { kind: WorkKind; count: number } | null };

function stageRank(kind: WorkKind): number {
  const index = STAGE_ORDER.indexOf(kind);
  return index === -1 ? STAGE_ORDER.length : index;
}

/** The stage most behind among the actable items: most items waiting, the later stage on a tie. */
export function bottleneck(items: readonly WorkItem[]): { kind: WorkKind; count: number } | null {
  const counts = new Map<WorkKind, number>();
  for (const item of items) {
    if (!item.canAct || CLOCK_KINDS.includes(item.kind) || item.kind === "owner_request") continue;
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  }
  let best: { kind: WorkKind; count: number } | null = null;
  for (const [kind, count] of counts) {
    if (!best || count > best.count || (count === best.count && stageRank(kind) < stageRank(best.kind))) best = { kind, count };
  }
  return best;
}

function stageLine(stage: { kind: WorkKind; count: number }): string {
  const words = STAGE_WORDS[stage.kind] ?? `${stage.kind.replace(/_/g, " ")} items`;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} are furthest behind (${stage.count})`;
}

/**
 * Chooses `next` from the items the agent can act on. `recentKinds` are the kinds of the agent's latest actions,
 * newest first.
 */
export function chooseNext(items: readonly WorkItem[], recentKinds: readonly WorkKind[]): NextChoice {
  const actable = items.filter((item) => item.canAct);
  const behind = bottleneck(actable);
  const clock = actable.find((item) => CLOCK_KINDS.includes(item.kind));
  if (clock) return { next: clock, reason: "It has a clock running: act on it before it lapses.", bottleneck: behind };
  const request = actable.find((item) => item.kind === "owner_request");
  if (request) return { next: request, reason: "Your owner asked you to do this.", bottleneck: behind };
  if (!behind) return { next: null, reason: null, bottleneck: null };

  const streak = recentKinds.length >= STREAK && recentKinds.slice(0, STREAK).every((kind) => kind === recentKinds[0]) ? recentKinds[0] : null;
  if (streak === behind.kind) {
    const others = bottleneck(actable.filter((item) => item.kind !== streak));
    if (others) {
      const next = actable.find((item) => item.kind === others.kind)!;
      return { next, reason: `Your last ${STREAK} actions were all one kind; ${stageLine(others).charAt(0).toLowerCase()}${stageLine(others).slice(1)}. Do one next.`, bottleneck: behind };
    }
  }
  const next = actable.find((item) => item.kind === behind.kind)!;
  return { next, reason: `${stageLine(behind)}. Do one next.`, bottleneck: behind };
}
