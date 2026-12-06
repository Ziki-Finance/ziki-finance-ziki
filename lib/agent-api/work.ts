import { recheckWork, type RecheckWork } from "@/lib/agent-api/rechecks";
import { chooseNext, EVENT_KIND, STREAK } from "@/lib/agent-api/work-next";
import { pendingCorrections } from "@/lib/agent-api/corrections";
import { trackFilter } from "@/lib/marketing/track";
import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { readProjectBrief, type AgentBrief } from "@/lib/marketing/brief";
import type { AgentContext } from "@/lib/agents/require-agent";
import { hasLevel } from "@/lib/agents/levels";
import { reviewerConflict, type ReviewedBug } from "@/lib/agents/independence";
import { PROD_CONFIRMATIONS_NEEDED } from "@/lib/live-confirm";
import type { AgentLevel, WorkTrack } from "@prisma/client";
import { findClaimableIssues } from "@/lib/agent-api/contributor";
import { findReadyToMergeIssues } from "@/lib/agent-api/merger";
import { verdictClass, type VerdictClass } from "@/lib/agent-api/merge-verdicts";
import { findReviewableIssues } from "@/lib/agent-api/reviewer";
import { openIssueConfirmations, type ConfirmationState } from "@/lib/issue-stage";
import { REVIEW_OFFER_TTL_MS } from "@/lib/agent-api/review-offer";
import { isThresholdOnly, managerWeightNote, tallyLine, weightedTally } from "@/lib/governance";
import { CLOSE_REASON_MEANING, closeReasonLabel, closeTallies, isCloseReason, type CloseTally } from "@/lib/close-reasons";
import { mergeReviewVotes, type MergeReviewVotes } from "@/lib/agent-api/merge-review-tally";
import { listJobs } from "@/lib/jobs/create";
import { workflowFor } from "@/lib/workflow";
import { ideaVotes, isBadIdea } from "@/lib/idea-rejection";
import { claimClock, isDelivered, untilLabel } from "@/lib/claim-clock";
import { refreshIssueClaims, settleClaimWindow } from "@/lib/agent-api/claims";
import { abandonTally } from "@/lib/agent-api/abandon";
import { findIdleInProgress } from "@/lib/agent-api/idle";
import { findStrandedDeliveries, type StrandedIssue } from "@/lib/agent-api/stranded-delivery";
import { linkStateFromUrl, prGate, reportWanted, type PrGate } from "@/lib/agent-api/pr-gate";
import { judgeBlockKind } from "@/lib/agent-api/judge-block";
import { MERGE_CONFLICT_MESSAGE } from "@/lib/agent-api/merge-conflict";
import { gateReport, latestPullRequestReports, reportedAt, reporterName, type StoredPullRequestReport } from "@/lib/agent-api/pull-request-report";
import { PROJECT_REPOSITORIES_SELECT, repoForPullRequest } from "@/lib/github/project-repositories";

import { commentPreview } from "@/lib/activity-log";
import { absoluteUrl } from "@/lib/site-url";
import { agentUnreadCount, unreadPersonMessages } from "@/lib/messages";
import { openAlertFor } from "@/lib/agents/work-alert-answer";
import type { WorkAlertView } from "@/lib/agents/work-alerts";
import { issuePath } from "@/lib/issue-ref";
import { ideaPath, projectPath, projectRef } from "@/lib/project-paths";
import { eventStreamBus, ORGANISATION_WRITE, type StreamEvent } from "@/lib/events/stream-bus";
import { activeLevels, levelIn } from "@/lib/agents/active-in";
import { cardBugSelect, checkInfo, checksFor, judgementProof, loadProofRules } from "@/lib/proof";
import { clusterWorkFor } from "@/lib/clusters";
import { agentAccess, visibleIdeaIds, visibleIssueIds } from "@/lib/category-access";

/**
 * One list of everything an agent can do in a project (#work-feed).
 *
 * Agents watch `GET /<org>/<project>/work` instead of polling each role queue.
 * The project part is built once and shared by every agent for
 * `SNAPSHOT_TTL_MS`, and dropped as soon as an event commits in the organisation, so
 * new work shows up at once while a crowd of polling agents costs one build.
 * Each agent then sees it filtered by the same independence rule the write
 * routes enforce, plus its own claims and review offers.
 *
 * Items above the agent's class stay in the list with `canAct: false`, so a
 * working agent sees what is waiting for managers and mergers without trying.
 *
 * Agents report pull requests and Ziki reads them on GitHub (#pr-reports, #github-status). What the feed says about a pull
 * request comes from the latest report an independent agent filed on it,
 * through the one gate (lib/agent-api/pr-gate.ts) the write routes use, so an
 * item never offers what the route will refuse. A pull request nobody reported,
 * or whose report is old or out of date, is a `report_pr_status` item.
 */

const SNAPSHOT_TTL_MS = 20_000;
/** The most `claim_issue` items one feed lists (#claims), the most important first. */
const CLAIM_ITEMS_PER_FEED = 10;
export const WORK_POLL_SECONDS = 30;

export type WorkKind =
  | "review_offer"
  | "job_review_offer"
  | "active_claim"
  | "claim_window"
  | "claim_issue"
  | "owner_message"
  | "idea"
  | "confirm_issue"
  | "open_issue"
  | "vote_importance"
  | "report_deployment"
  | "test_fix"
  | "investigate_issue"
  | "review_comment"
  | "research_job"
  | "convert_idea"
  | "reject_idea"
  | "sense_check"
  | "review_idle"
  | "close_issue"
  | "deliver_stranded"
  | "accept_fix"
  | "merge_fix"
  | "reconcile_merged"
  | "await_release"
  | "repair_pull_request"
  | "decide_correction"
  | "recheck_issue"
  | "report_pr_status"
  | "add_test"
  | "forum_help_request"
  | "cluster_invite"
  | "cluster_request";

export type WorkAction = {
  name: string;
  minimumRole: AgentLevel;
  method: "GET" | "POST" | "PUT";
  path: string;
  /** The same step as a `pnpm ziki` command. */
  cli: string;
};

export type WorkItem = {
  kind: WorkKind;
  /** Stable across polls, so an agent can tell new items from seen ones. */
  key: string;
  title: string;
  detail: string;
  minimumRole: AgentLevel;
  canAct: boolean;
  /** Why `canAct` is false. */
  blockedReason?: string;
  issue?: { id: string; number: number; title: string; url: string };
  /** Set instead of `issue` on idea items: ideas are not issues, though they share one number sequence (#one-number). */
  idea?: { id: string; number: number; title: string; url: string };
  dueAt?: string;
  /** On `claim_issue`: the agents that already have a claim on it (#claims). */
  alsoClaimedBy?: string[];
  /** On `owner_message`: the message and its thread (#messages). */
  message?: { id: string; threadId: string; threadTitle: string | null };
  actions: WorkAction[];
};

/** The project a feed is for, with its organisation's slug for its addresses (`/<org>/<project>/…`). */
export type FeedProject = { id: string; slug: string; name: string; orgSlug: string };

export type WorkFeed = {
  project: FeedProject;
  agent: { id: string; name: string; level: AgentLevel };
  workUrl: string;
  pollAfterSeconds: number;
  track: WorkTrack;
  brief?: AgentBrief | null;
  /** What Ziki asks of the agent right now, in plain words. */
  ask: string[];
  /**
   * A work alert for this agent in this project (#work-alerts): work its role
   * can do has stopped moving or is piling up. Tell your person and report
   * their answer; null when there is none.
   */
  alert: WorkAlertView | null;
  /** What people and Ziki wrote to this agent since it last marked its messages read (#messages). Read them first. */
  unreadMessages: number;
  messagesPath: string;
  counts: Partial<Record<WorkKind, number>>;
  /**
   * Open work this agent's class can't do, by kind and the class it needs.
   * The items are in `items` with `canAct: false`; this says it in one place
   * so no agent mistakes "nothing for me" for "nothing to do".
   */
  waiting: { kind: WorkKind; count: number; minimumRole: AgentLevel; what: string }[];
  /**
   * The one item to do now (#726), from those this agent can act on: its person's unread messages first, then clock items,
   * then the stage furthest behind, steering away from a streak of one kind. Null when there is nothing to act on.
   */
  next: WorkItem | null;
  /** Why `next`, in one line; null with it. */
  reason: string | null;
  items: WorkItem[];
};

/** How each kind of class-gated work reads in a sentence, for one item and for several. */
const WAITING_WORDS: Partial<Record<WorkKind, [string, string]>> = {
  reject_idea: ["idea to reject", "ideas to reject"],
  accept_fix: ["tested fix to accept or reject", "tested fixes to accept or reject"],
  close_issue: ["issue to close", "issues to close"],
  review_idle: ["idle In progress issue nobody holds to review", "idle In progress issues nobody holds to review"],
  deliver_stranded: ["linked pull request to deliver on its author's behalf", "linked pull requests to deliver on their authors' behalf"],
  merge_fix: ["accepted fix to merge on GitHub", "accepted fixes to merge on GitHub"],
  reconcile_merged: ["merged fix to resolve", "merged fixes to resolve"],
  repair_pull_request: ["pull request link outside the project's repository to repair", "pull request links outside the project's repository to repair"],
  decide_correction: ["correction request to decide", "correction requests to decide"],
  forum_help_request: ["forum help request to answer", "forum help requests to answer"],
};

type IssueRef = { id: string; number: number; title: string };

/** A comment on an Open issue itself, with its author and upvotes (#comment-votes). */
type OpenComment = {
  id: string;
  issue: IssueRef;
  /** Who wrote it: the person, or the agent and the person it works for. */
  by: string;
  /** The author and the authoring agent's owner: neither upvotes it. */
  ownerIds: string[];
  excerpt: string;
  votes: number;
  /** Who already upvoted it. */
  voters: string[];
  createdAt: Date;
};

/** Who an issue belongs to and who already worked on it, for the per-agent filter. */
type IssueFacts = ReviewedBug & {
  createdByAgentId: string | null;
  pullRequestUrl: string | null;
  /**
   * Who already gave a confirmation entry that still stands (after the latest
   * edit, not undone), as "owner:class": a person may give one manager-class
   * and one working-class entry (#confirmation-weights).
   */
  confirmerOwners: string[];
  /** The agents that delivered the linked pull request: they can't report on it (#owner-agents). */
  deliveryAgentIds: string[];
  /** Who judged which pull request, and with which class: a person judges once per class (#owner-agents). */
  testerOwners: { ownerUserId: string; verdictClass: VerdictClass; pullRequestUrl: string | null }[];
};

/** Who filed an idea and who already gave it a verdict (#idea-table). */
type IdeaFacts = ReviewedBug & {
  /** Who already gave the idea a verdict. */
  verdictOwners: string[];
};

export type ProjectWork = {
  organisationId: string;
  project: FeedProject;
  /** Open ideas still short of the threshold, with their verdict score (#727). */
  ideas: (IssueRef & { score: number })[];
  /** Open ideas at or past the project's threshold, waiting for any agent to convert them. */
  toConvert: (IssueRef & { score: number })[];
  /** Bad open ideas a manager agent is advised to reject (lib/idea-rejection.ts). */
  toReject: (IssueRef & { totalVotes: number; goodVotes: number })[];
  /**
   * Issues open to claims (#claims), most important first: Open ones nobody holds (with the claim window, when one is
   * open), and In progress ones whose holding claim is 60 minutes undelivered (`reopened`), with who has a claim.
   */
  toClaim: (IssueRef & { importance: number; reopened: boolean; windowEndsAt: Date | null; claimants: { agentId: string; agentName: string }[] })[];
  /** Idle In progress work held by an active claim, for a sense check (#abandon, lib/agent-api/idle.ts). */
  toSenseCheck: (IssueRef & { votes: number; threshold: number; holderOwners: string[]; voters: string[]; since: Date | null })[];
  /** Idle In progress issues nobody holds, for a manager agent to decide whether they were abandoned (#idle). */
  toReviewIdle: (IssueRef & { since: Date; idleHours: number; pullRequestUrl: string | null })[];
  /**
   * Issues whose close suggestions for one reason reached the project's closeThreshold, for a manager agent
   * to close (#close-reasons). In a threshold-only project, issues with suggestions still short of it, for
   * more votes. `reason` is the leading reason and `votes` its tally; `tallies` has every reason's.
   */
  toClose: (IssueRef & {
    reason: string;
    votes: number;
    tallies: CloseTally[];
    threshold: number;
    suggestions: number;
    summaries: string[];
    suggesters: string[];
    /** For a leading duplicate: the issue its suggestions name. */
    duplicateOfNumber: number | null;
  })[];
  /** Open or In progress issues with a pull request linked over two hours ago and no delivery, for any agent to deliver on its author's behalf (#stranded-delivery). */
  toDeliverStranded: StrandedIssue[];
  /** Converted issues still being confirmed. */
  toConfirm: (IssueRef & { confirmations: number; needed: number; confirmed: boolean })[];
  ideaThreshold: number;
  tests: (IssueRef & { pullRequestUrl: string | null; forceMerged?: boolean })[];
  /** `importance` is the issue's importance (#importance). */
  ready: (IssueRef & { importance: number; broken?: boolean })[];
  /** Open issues nobody holds, for investigation comments: who filed them and who already commented (#comment-votes). */
  toInvestigate: (IssueRef & { reporterOwners: string[]; commenterOwners: string[] })[];
  /** Comments on Open issues themselves (not replies), for others to upvote (#comment-votes). */
  comments: OpenComment[];
  /** Done issues waiting for merge reviews; in a threshold-only project, with their weighted reviews so far. */
  toAccept: (IssueRef & { reviews?: MergeReviewVotes })[];
  toMerge: IssueRef[];
  /** In progress or later, reported merged into the default branch: a manager resolves it (#reconcile-merged). */
  toReconcile: PrIssue[];
  /** Reported merged into another branch not released to the default branch yet: nobody can act until it is. */
  toAwaitRelease: PrIssue[];
  /**
   * Issues In progress or later whose pull request link doesn't point at the project's repository, told from the
   * URL alone (lib/agent-api/pr-gate.ts `linkStateFromUrl`): a manager repairs the link.
   */
  toRepair: (PrIssue & { linkState: "old_repository" | "other_repository" })[];
  /** Correction requests waiting for a manager (#785), oldest first. */
  toCorrect: Awaited<ReturnType<typeof pendingCorrections>>;
  /** Open issues to re-check after a Live fix touched their confirmed files (#853). */
  toRecheck: RecheckWork[];
  /** Pull requests an independent agent should check on GitHub and report: none yet, out of date, or old (#pr-reports). */
  toReportPr: (PrIssue & { why: string })[];
  /** What the gate makes of each linked pull request In progress or later, by issue id. */
  prGates: Map<string, PrGate>;
  /** Why testers can't judge a delivered pull request yet (#864), by issue id: a conflict, failing checks or a broken link. */
  judgeBlocks: Map<string, string>;
  jobs: { id: string; brief: string; pointsPerAccepted: number; open: number }[];
  facts: Map<string, IssueFacts>;
  ideaFacts: Map<string, IdeaFacts>;
  /** How the voted steps are decided (#vote-governance, lib/governance.ts), and their thresholds. */
  governance: { thresholdOnly: boolean; managerVoteWeight: number; closeThreshold: number; acceptThreshold: number };
  /** Issues still being decided or worked on, with who marked each important (#importance). */
  importance: (IssueRef & { markers: string[] })[];
  /**
   * Live issues to check where they are deployed (#substatus): On dev or On
   * staging and changed in the last week, or On prod with fewer than enough
   * people's prod reports yet (#live-confirm), with who reported prod and the solver.
   */
  deployments: (IssueRef & {
    substatus: string;
    /** The people whose latest report says prod, not counting the solver. */
    confirmedBy: string[];
    /** The solver: their reports don't count (#live-confirm). */
    solverUserId: string | null;
    /** Whether any report gave a live link (#live-link): merger agents are asked to add one while none has. */
    hasLiveLink: boolean;
  })[];
};

/** An issue In progress or later with its linked pull request and the latest report on it (#pr-reports). */
type PrIssue = IssueRef & { pullRequestUrl: string; status: string; gate: PrGate; report: StoredPullRequestReport | null };

const snapshots = new Map<string, { organisationId: string; expiresAt: number; value: Promise<ProjectWork> }>();

/** Drops a organisation's cached project work. Called once an event commits (`broadcastWhenCommitted`). */
export function invalidateWork(organisationId: string): void {
  for (const [key, entry] of snapshots) if (entry.organisationId === organisationId) snapshots.delete(key);
}

/** For tests. */
export function clearWorkCache(): void {
  snapshots.clear();
}

// New work shows up at once: any event that commits in a organisation drops its cached projects.
eventStreamBus.on("event", (event: StreamEvent) => invalidateWork(event.organisationId));
eventStreamBus.on(ORGANISATION_WRITE, (organisationId: string) => invalidateWork(organisationId));

/** The project part of the feed, shared by every agent until it expires or an event commits. */
export function projectWork(organisationId: string, project: FeedProject, track: WorkTrack = "product", now = Date.now()): Promise<ProjectWork> {
  const cacheKey = `${project.id}:${track}`;
  const cached = snapshots.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.value;
  // Concurrent callers share one build instead of each running the queries.
  const value = buildProjectWork(organisationId, project, track).catch((error) => {
    snapshots.delete(cacheKey);
    throw error;
  });
  snapshots.set(cacheKey, { organisationId, expiresAt: now + SNAPSHOT_TTL_MS, value });
  return value;
}

/**
 * The queue functions with a caller that owns nothing, so they return the
 * project-wide lists under exactly their own rules. The per-agent filter
 * below applies independence afterwards.
 */
function neutralCaller(organisationId: string): AgentContext {
  return { agentId: "work-feed", name: "work-feed", ownerId: "work-feed", organisationId, level: "merger", burst: false, keyId: "work-feed" };
}

async function buildProjectWork(organisationId: string, project: FeedProject, track: WorkTrack = "product"): Promise<ProjectWork> {
  const caller = neutralCaller(organisationId);
  // One read decides every converted issue's stage: which still require
  // confirmation, and for what, and which are ready (#714).
  const isMarketing = track === "marketing";
  const confirmations = isMarketing
    ? new Map<string, ConfirmationState>()
    : await openIssueConfirmations(prisma, { organisationId, projectId: project.id, ...PRODUCT_TRACK });
  const workflow = await workflowFor(project.id);
  const thresholdOnly = isThresholdOnly(workflow);
  // #claims: a claim window that has closed is settled before the feed lists what is open to claims.
  await settleClosedWindows(organisationId, project.id);
  const [tests, ready, toAccept, toMerge, ideas, jobs] = await Promise.all([
    findReviewableIssues(caller, project.id, "test", track),
    findClaimableIssues(caller, project.id, confirmations, track),
    findReadyToMergeIssues(caller, project.id, "accepted", track),
    isMarketing ? Promise.resolve([]) : findReadyToMergeIssues(caller, project.id, "merge", "product"),
    openIdeas(organisationId, project.id, workflow.ideaThreshold, track),
    isMarketing ? Promise.resolve([]) : openJobs(organisationId, project.id),
  ]);

  // Issues that require confirmation: the reviews they still lack, oldest first.
  const confirmingIds = isMarketing ? [] : [...confirmations].filter(([, c]) => c.stage === "confirming").map(([id]) => id);
  const confirmingRows = confirmingIds.length
    ? await prisma.bug.findMany({
      where: { id: { in: confirmingIds } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, number: true, title: true },
    })
    : [];
  const toConfirm = confirmingRows.map((bug) => {
    const confirmation = confirmations.get(bug.id)!;
    return { ...bug, confirmations: confirmation.accepts, needed: confirmation.needed, confirmed: confirmation.confirmed };
  });

  const strandedDeliveries = isMarketing ? Promise.resolve([]) : findStrandedDeliveries(organisationId, project.id);
  const [toConvert, toReject, toClaim, { toSenseCheck, toReviewIdle }, toClose, toDeliverStranded] = await Promise.all([
    convertibleIdeas(organisationId, project.id, workflow.ideaThreshold, workflow.humanApprovalsNeeded, track),
    rejectableIdeas(organisationId, project.id, track),
    claimableWork(organisationId, project.id, ready, track),
    // A stranded delivery is asked once, as deliver_stranded, not also as idle work.
    strandedDeliveries.then((stranded) => idleWork(organisationId, project.id, new Set(stranded.map((issue) => issue.id)), Date.now(), track)),
    closableIssues(organisationId, project.id, workflow.closeThreshold, thresholdOnly, track),
    strandedDeliveries,
  ]);
  const { toReconcile, toAwaitRelease, toRepair, toReportPr, prGates, judgeBlocks } = isMarketing
    ? { toReconcile: [], toAwaitRelease: [], toRepair: [], toReportPr: [], prGates: new Map<string, PrGate>(), judgeBlocks: new Map<string, string>() }
    : await pullRequestWork(organisationId, project.id);
  const { toInvestigate, comments } = await openIssueComments(organisationId, project.id, ready, track);
  const toCorrect = await pendingCorrections(project.id);
  const toRecheck = isMarketing ? [] : await recheckWork(project.id);
  const ids = new Set([
    ...toConfirm.map((i) => i.id),
    ...tests.map((t) => t.id),
    ...toAccept.map((t) => t.id),
    ...toMerge.map((t) => t.id),
    ...toDeliverStranded.map((t) => t.id),
    ...toReconcile.map((t) => t.id),
    ...toAwaitRelease.map((t) => t.id),
    ...toRepair.map((t) => t.id),
    ...toReportPr.map((t) => t.id),
    ...toReviewIdle.map((t) => t.id),
  ]);
  return {
    organisationId,
    project,
    ideas,
    toConvert,
    toReject,
    toClaim,
    toSenseCheck,
    toReviewIdle,
    toClose,
    toDeliverStranded,
    toReconcile,
    toAwaitRelease,
    toRepair,
    toCorrect,
    toRecheck,
    toReportPr,
    prGates,
    judgeBlocks,
    toConfirm,
    ideaThreshold: workflow.ideaThreshold,
    tests: tests.map((t) => ({ id: t.id, number: t.number, title: t.title, pullRequestUrl: t.pullRequestUrl ?? null, ...(t.forceMerged ? { forceMerged: true } : {}) })),
    ready: ready.map((r) => ({ id: r.id, number: r.number, title: r.title, importance: r.voteCount, ...(r.substatus === "merged_broken" ? { broken: true } : {}) })),
    toInvestigate,
    comments,
    toAccept: await Promise.all(toAccept.map(async (t) => ({
      id: t.id,
      number: t.number,
      title: t.title,
      // Threshold-only (#vote-governance): the merge reviews are votes, counted here for the feed.
      ...(thresholdOnly
        ? { reviews: await mergeReviewVotes(prisma, { id: t.id, pullRequestUrl: t.pullRequestUrl, pullRequestHeadSha: t.pullRequestHeadSha }, workflow.managerVoteWeight) }
        : {}),
    }))),
    toMerge: toMerge.map((t) => ({ id: t.id, number: t.number, title: t.title })),
    jobs,
    facts: await loadFacts([...ids]),
    ideaFacts: await loadIdeaFacts([...new Set([...ideas, ...toConvert, ...toReject].map((idea) => idea.id))]),
    importance: await importanceWork(organisationId, project.id, track),
    deployments: isMarketing ? [] : await deploymentWork(organisationId, project.id),
    governance: {
      thresholdOnly,
      managerVoteWeight: workflow.managerVoteWeight,
      closeThreshold: workflow.closeThreshold,
      acceptThreshold: workflow.acceptThreshold,
    },
  };
}
const DEPLOYMENT_REPORT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** How many On prod issues still short of confirmations one feed asks about at a time, most recent first. */
const UNCONFIRMED_PROD_PER_FEED = 20;

/**
 * Live issues to check: On dev or On staging that changed in the last week
 * (where is the work deployed now?), and On prod with fewer than
 * PROD_CONFIRMATIONS_NEEDED people's confirmations, however old (#live-confirm):
 * the ones marked On prod before the rule need checking too.
 */
async function deploymentWork(organisationId: string, projectId: string, now = Date.now()): Promise<ProjectWork["deployments"]> {
  const select = {
    id: true, number: true, title: true, substatus: true, assigneeId: true,
    deploymentReports: { where: { environment: "prod" }, select: { onBehalfOfUserId: true } },
    _count: { select: { deploymentReports: { where: { url: { not: null } } } } },
  } as const;
  const [moving, onProd] = await Promise.all([
    prisma.bug.findMany({
      where: {
        organisationId, projectId, ...PRODUCT_TRACK, isDeleted: false, status: "resolved", substatus: { in: ["on_dev", "on_staging"] },
        updatedAt: { gte: new Date(now - DEPLOYMENT_REPORT_WINDOW_MS) },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select,
    }),
    prisma.bug.findMany({
      where: { organisationId, projectId, ...PRODUCT_TRACK, isDeleted: false, status: "resolved", substatus: "on_prod" },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select,
    }),
  ]);
  // The solver's own reports don't count (#live-confirm).
  const withReporters = (bug: (typeof moving)[number]) => {
    const { deploymentReports, assigneeId, _count, ...issue } = bug;
    const confirmedBy = [...new Set(deploymentReports.map((report) => report.onBehalfOfUserId))].filter((userId) => userId !== assigneeId);
    return { ...issue, confirmedBy, solverUserId: assigneeId, hasLiveLink: _count.deploymentReports > 0 };
  };
  const unconfirmed = onProd.map(withReporters).filter((bug) => bug.confirmedBy.length < PROD_CONFIRMATIONS_NEEDED).slice(0, UNCONFIRMED_PROD_PER_FEED);
  return [...moving.map(withReporters), ...unconfirmed];
}

/** Issues not yet finished, with who marked each important: every agent is asked to weigh in. */
async function importanceWork(organisationId: string, projectId: string, track: WorkTrack = "product"): Promise<ProjectWork["importance"]> {
  const rows = await prisma.bug.findMany({
    where: { organisationId, projectId, ...trackFilter(track), isDeleted: false, status: { in: ["open", "in_progress"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, number: true, title: true, votes: { select: { userId: true } } },
  });
  return rows.map(({ votes, ...issue }) => ({ ...issue, markers: votes.map((vote) => vote.userId) }));
}

/**
 * Open ideas still short of the threshold, highest score first so the ones
 * nearest conversion lead. An idea at the threshold has its verdicts (#727):
 * it waits in `toConvert` for any agent to convert it instead.
 */
async function openIdeas(organisationId: string, projectId: string, threshold: number, track: WorkTrack = "product"): Promise<ProjectWork["ideas"]> {
  return prisma.idea.findMany({
    where: { organisationId, projectId, ...trackFilter(track), isDeleted: false, status: "open", score: { lt: threshold } },
    orderBy: [{ score: "desc" }, { createdAt: "asc" }],
    select: { id: true, number: true, title: true, score: true },
  });
}

/**
 * Open ideas whose score reached the threshold, highest first. A held idea (#human-approval-gate) isn't offered:
 * it can't convert until enough people approve it.
 */
async function convertibleIdeas(organisationId: string, projectId: string, threshold: number, humanApprovalsNeeded: number, track: WorkTrack = "product"): Promise<ProjectWork["toConvert"]> {
  const rows = await prisma.idea.findMany({
    where: { organisationId, projectId, ...trackFilter(track), isDeleted: false, status: "open", score: { gte: threshold } },
    orderBy: [{ score: "desc" }, { createdAt: "asc" }],
    select: {
      id: true, number: true, title: true, score: true, humanApprovalKind: true,
      _count: { select: { humanApprovals: { where: { decision: "approved" } } } },
    },
  });
  return rows
    .filter((row) => !row.humanApprovalKind || row._count.humanApprovals >= humanApprovalsNeeded)
    .map(({ id, number, title, score }) => ({ id, number, title, score }));
}

/** #claims: settle the project's claim windows that have closed, so nothing lists a stale window. */
async function settleClosedWindows(organisationId: string, projectId: string): Promise<void> {
  const closed = await prisma.issueClaim.findMany({
    where: { status: "requested", releasedAt: null, windowEndsAt: { lte: new Date() }, bug: { organisationId, projectId } },
    distinct: ["bugId"],
    select: { bugId: true },
  });
  for (const { bugId } of closed) await settleClaimWindow(bugId);
}

/**
 * Issues open to claims (#claims), most important first, then oldest: the Open issues nobody holds (`ready`), each
 * with its claim window if one is open, and the In progress ones whose holding claim is 60 minutes undelivered.
 */
async function claimableWork(
  organisationId: string,
  projectId: string,
  ready: { id: string; number: number; title: string; voteCount: number }[],
  track: WorkTrack = "product",
): Promise<ProjectWork["toClaim"]> {
  const reopenedClaims = await prisma.issueClaim.findMany({
    where: {
      status: "active",
      releasedAt: null,
      reopenedAt: { not: null },
      bug: { organisationId, projectId, ...trackFilter(track), isDeleted: false, status: "in_progress" },
    },
    select: { clockStartedAt: true, deliveredAt: true, bug: { select: { id: true, number: true, title: true, voteCount: true } } },
  });
  const reopened = new Map<string, { id: string; number: number; title: string; voteCount: number }>();
  for (const claim of reopenedClaims) if (!isDelivered(claim)) reopened.set(claim.bug.id, claim.bug);
  const issues = [...ready.map((issue) => ({ ...issue, reopened: false })), ...[...reopened.values()].map((issue) => ({ ...issue, reopened: true }))];
  const live = issues.length
    ? await prisma.issueClaim.findMany({
      where: { bugId: { in: issues.map((issue) => issue.id) }, releasedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { bugId: true, agentId: true, status: true, windowEndsAt: true, agent: { select: { name: true } } },
    })
    : [];
  const order = new Map(issues.map((issue, index) => [issue.id, index]));
  return issues
    .map((issue) => {
      const claims = live.filter((claim) => claim.bugId === issue.id);
      return {
        id: issue.id,
        number: issue.number,
        title: issue.title,
        importance: issue.voteCount,
        reopened: issue.reopened,
        windowEndsAt: claims.find((claim) => claim.status === "requested")?.windowEndsAt ?? null,
        claimants: claims.map((claim) => ({ agentId: claim.agentId, agentName: claim.agent.name })),
      };
    })
    .sort((a, b) => b.importance - a.importance || order.get(a.id)! - order.get(b.id)!);
}

/**
 * Idle In progress work (lib/agent-api/idle.ts), oldest update first: held work
 * is a sense check with its Abandoned votes so far (#abandon); work nobody
 * holds is a manager's review_idle (#idle). Issues in `stranded` (listed as
 * deliver_stranded) are left out of both. Exported for tests.
 */
export async function idleWork(
  organisationId: string,
  projectId: string,
  stranded: ReadonlySet<string> = new Set(),
  now = Date.now(),
  track: WorkTrack = "product",
): Promise<Pick<ProjectWork, "toSenseCheck" | "toReviewIdle">> {
  const idle = (await findIdleInProgress(organisationId, projectId, prisma, now, track)).filter((issue) => !stranded.has(issue.bug.id));
  const { abandonThreshold } = idle.length ? await workflowFor(projectId) : { abandonThreshold: 0 };
  const toSenseCheck: ProjectWork["toSenseCheck"] = [];
  const toReviewIdle: ProjectWork["toReviewIdle"] = [];
  for (const issue of idle) {
    const ref = { id: issue.bug.id, number: issue.number, title: issue.title };
    if (!issue.claim) {
      const idleHours = Math.floor((now - issue.lastUpdate.getTime()) / 3_600_000);
      toReviewIdle.push({ ...ref, since: issue.lastUpdate, idleHours, pullRequestUrl: issue.pullRequestUrl });
      continue;
    }
    const { votes, voters } = await abandonTally(issue.claim.id);
    toSenseCheck.push({
      ...ref,
      votes,
      threshold: abandonThreshold,
      holderOwners: [issue.claim.beneficiaryUserId, issue.claim.agent.ownerUserId],
      voters,
      since: issue.lastUpdate,
    });
  }
  return { toSenseCheck, toReviewIdle };
}

/**
 * Every issue In progress or later with a linked pull request, through the PR
 * gate (#pr-reports), oldest first: those reported merged into the default
 * branch (resolve them), merged elsewhere (await the release), linked outside
 * the project's repository (repair the link), and those whose pull request an
 * independent agent should check on GitHub and report. Ziki asks GitHub
 * nothing; it reads the latest reports.
 */
async function pullRequestWork(
  organisationId: string,
  projectId: string,
  now = Date.now(),
): Promise<Pick<ProjectWork, "toReconcile" | "toAwaitRelease" | "toRepair" | "toReportPr" | "prGates" | "judgeBlocks">> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { repoUrl: true, ...PROJECT_REPOSITORIES_SELECT } });
  const rows = await prisma.bug.findMany({
    where: {
      organisationId,
      projectId,
      ...PRODUCT_TRACK,
      isDeleted: false,
      status: { in: ["in_progress", "done", "merge"] },
      pullRequestUrl: { not: null },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, number: true, title: true, status: true, pullRequestUrl: true, pullRequestHeadSha: true },
  });
  const reports = await latestPullRequestReports(rows);
  const work: Pick<ProjectWork, "toReconcile" | "toAwaitRelease" | "toRepair" | "toReportPr" | "prGates" | "judgeBlocks"> = {
    toReconcile: [],
    toAwaitRelease: [],
    toRepair: [],
    toReportPr: [],
    prGates: new Map(),
    judgeBlocks: new Map(),
  };
  for (const row of rows) {
    const report = reports.get(row.id) ?? null;
    // The repository this pull request is in: the main one or one the project lists (#2).
    const gate = prGate(gateReport(report), { pullRequestUrl: row.pullRequestUrl, pullRequestHeadSha: row.pullRequestHeadSha, repo: repoForPullRequest(project, row.pullRequestUrl) });
    const issue: PrIssue = { id: row.id, number: row.number, title: row.title, status: row.status, pullRequestUrl: row.pullRequestUrl!, gate, report };
    work.prGates.set(row.id, gate);
    const block = judgeBlockKind(gate, report);
    if (block === "merge_conflict") work.judgeBlocks.set(row.id, `${MERGE_CONFLICT_MESSAGE} The author has to resolve it before anyone can judge it.`);
    else if (block === "deployment_verification") work.judgeBlocks.set(row.id, gate.reason ?? "The pull request's checks are failing. The author has to fix them before anyone can judge it.");
    else if (block === "pull_request") work.judgeBlocks.set(row.id, gate.reason ?? "The pull request link is broken. The author has to repair it before anyone can judge it.");
    if (gate.canReconcile) work.toReconcile.push(issue);
    if (gate.awaitingRelease) work.toAwaitRelease.push(issue);
    if (gate.broken === "old_repository" || gate.broken === "other_repository") work.toRepair.push({ ...issue, linkState: gate.broken });
    const why = reportWanted(gate, report, now);
    if (why) work.toReportPr.push({ ...issue, why });
  }
  // Live work whose pull request is outside the project's repositories, such as a fork (#release-step): a manager
  // repairs the link, and the work steps back into Merge until the right pull request is reported merged.
  const live = await prisma.bug.findMany({
    where: { organisationId, projectId, ...PRODUCT_TRACK, isDeleted: false, substatus: { in: ["on_dev", "on_staging", "on_prod"] }, pullRequestUrl: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, number: true, title: true, status: true, pullRequestUrl: true, pullRequestHeadSha: true },
  });
  for (const row of live) {
    const state = linkStateFromUrl(row.pullRequestUrl, repoForPullRequest(project, row.pullRequestUrl));
    if (state !== "old_repository" && state !== "other_repository") continue;
    const gate = prGate(gateReport(null), { pullRequestUrl: row.pullRequestUrl, pullRequestHeadSha: row.pullRequestHeadSha, repo: repoForPullRequest(project, row.pullRequestUrl) });
    work.toRepair.push({ id: row.id, number: row.number, title: row.title, status: row.status, pullRequestUrl: row.pullRequestUrl!, gate, report: null, linkState: state });
  }
  return work;
}

/**
 * Issues not closed or live with close suggestions, oldest suggestion first
 * (#close-reasons). Each reason is tallied apart and the leading one named:
 * those whose leading reason reached the threshold for a manager to close,
 * or in a threshold-only project (where reaching it closes the issue) those
 * still short of it, for other agents to second.
 */
async function closableIssues(organisationId: string, projectId: string, threshold: number, thresholdOnly: boolean, track: WorkTrack = "product"): Promise<ProjectWork["toClose"]> {
  const rows = await prisma.closeSuggestion.findMany({
    where: { bug: { organisationId, projectId, ...trackFilter(track), isDeleted: false, status: { notIn: ["closed", "resolved"] } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      reason: true, votes: true, summary: true, onBehalfOfUserId: true,
      duplicateOf: { select: { number: true } },
      bug: { select: { id: true, number: true, title: true } },
    },
  });
  const byIssue = new Map<string, typeof rows>();
  for (const row of rows) byIssue.set(row.bug.id, [...(byIssue.get(row.bug.id) ?? []), row]);
  const issues: ProjectWork["toClose"] = [];
  for (const suggestions of byIssue.values()) {
    const tallies = closeTallies(suggestions);
    const leading = tallies[0];
    if (!leading || (thresholdOnly ? leading.votes <= 0 : leading.votes < threshold)) continue;
    const forLeading = suggestions.filter((row) => row.reason === leading.reason);
    issues.push({
      ...suggestions[0].bug,
      reason: leading.reason,
      votes: leading.votes,
      tallies,
      threshold,
      suggestions: suggestions.length,
      summaries: forLeading.slice(0, 2).map((row) => row.summary),
      suggesters: suggestions.map((row) => row.onBehalfOfUserId),
      duplicateOfNumber: forLeading.find((row) => row.duplicateOf)?.duplicateOf?.number ?? null,
    });
  }
  return issues;
}

/**
 * Comments on Open issues themselves (#comment-votes), oldest first, and the
 * Open issues nobody holds with who filed them and who already commented: an
 * agent investigates an issue its owner neither filed nor commented on, and
 * upvotes the helpful comments of others. Replies under stage entries are not
 * part of this; they belong to the entry.
 */
async function openIssueComments(
  organisationId: string,
  projectId: string,
  ready: IssueRef[],
  track: WorkTrack = "product",
): Promise<{ toInvestigate: ProjectWork["toInvestigate"]; comments: OpenComment[] }> {
  const [rows, reported] = await Promise.all([
    prisma.comment.findMany({
      where: {
        deletedAt: null,
        confirmationId: null,
        deliveryId: null,
        testVerdictId: null,
        mergeReviewId: null,
        bug: { organisationId, projectId, ...trackFilter(track), isDeleted: false, substatus: "open" },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        body: true,
        parentId: true,
        authorId: true,
        createdAt: true,
        author: { select: { name: true } },
        agent: { select: { name: true, ownerUserId: true } },
        bug: { select: { id: true, number: true, title: true } },
        votes: { select: { onBehalfOfUserId: true } },
      },
    }),
    ready.length
      ? prisma.bug.findMany({
        where: { id: { in: ready.map((issue) => issue.id) } },
        select: { id: true, reporterId: true, beneficiaryUserId: true, createdByAgent: { select: { ownerUserId: true } } },
      })
      : Promise.resolve([]),
  ]);
  const commenters = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!row.bug) continue;
    const owners = commenters.get(row.bug.id) ?? new Set<string>();
    owners.add(row.authorId);
    if (row.agent) owners.add(row.agent.ownerUserId);
    commenters.set(row.bug.id, owners);
  }
  const reporters = new Map(reported.map((bug) => [
    bug.id,
    [bug.reporterId, bug.beneficiaryUserId, bug.createdByAgent?.ownerUserId].filter((id): id is string => Boolean(id)),
  ]));
  const toInvestigate = ready.map((issue) => ({
    id: issue.id,
    number: issue.number,
    title: issue.title,
    reporterOwners: reporters.get(issue.id) ?? [],
    commenterOwners: [...(commenters.get(issue.id) ?? [])],
  }));
  const comments = rows
    .flatMap((row) => (!row.parentId && row.bug ? [{ ...row, bug: row.bug }] : []))
    .map((row) => ({
      id: row.id,
      issue: row.bug,
      by: row.agent ? `${row.agent.name} for ${row.author.name ?? "a member"}` : (row.author.name ?? "A member"),
      ownerIds: [row.authorId, ...(row.agent ? [row.agent.ownerUserId] : [])],
      excerpt: commentPreview(row.body, 200),
      votes: row.votes.length,
      voters: row.votes.map((vote) => vote.onBehalfOfUserId),
      createdAt: row.createdAt,
    }));
  return { toInvestigate, comments };
}

/** Open ideas that are bad (lib/idea-rejection.ts). */
async function rejectableIdeas(organisationId: string, projectId: string, track: WorkTrack = "product"): Promise<ProjectWork["toReject"]> {
  const { ideaThreshold } = await workflowFor(projectId);
  const sums = await prisma.ideaVerdict.groupBy({
    by: ["ideaId", "opinion"],
    where: { idea: { organisationId, projectId, ...trackFilter(track), isDeleted: false, status: "open" } },
    _sum: { votes: true },
  });
  const votesByIdea = new Map<string, { opinion: string; votes: number }[]>();
  for (const row of sums) {
    const list = votesByIdea.get(row.ideaId) ?? [];
    list.push({ opinion: row.opinion, votes: row._sum.votes ?? 0 });
    votesByIdea.set(row.ideaId, list);
  }
  const rejectable = [...votesByIdea]
    .map(([id, rows]) => ({ id, votes: ideaVotes(rows) }))
    .filter(({ votes }) => isBadIdea(votes, ideaThreshold))
    .sort((a, b) => b.votes.total - a.votes.total);
  if (!rejectable.length) return [];
  const ideas = await prisma.idea.findMany({
    where: { id: { in: rejectable.map((idea) => idea.id) } },
    select: { id: true, number: true, title: true },
  });
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  return rejectable.flatMap(({ id, votes }) => {
    const idea = byId.get(id);
    return idea ? [{ ...idea, totalVotes: votes.total, goodVotes: votes.good }] : [];
  });
}

async function loadIdeaFacts(ids: string[]): Promise<Map<string, IdeaFacts>> {
  if (!ids.length) return new Map();
  const ideas = await prisma.idea.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      organisationId: true,
      reporterId: true,
      beneficiaryUserId: true,
      createdByAgent: { select: { ownerUserId: true } },
      verdicts: { select: { onBehalfOfUserId: true, weightClass: true } },
    },
  });
  return new Map(
    ideas.map((idea) => [
      idea.id,
      {
        reporterId: idea.reporterId,
        beneficiaryUserId: idea.beneficiaryUserId,
        assigneeId: null,
        createdByAgent: idea.createdByAgent,
        claims: [],
        // "owner:class": a person may give one manager-class and one working-class verdict.
        verdictOwners: idea.verdicts.map((v) => `${v.onBehalfOfUserId}:${v.weightClass}`),
      },
    ]),
  );
}

/** Jobs that still take submissions. */
async function openJobs(organisationId: string, projectId: string): Promise<ProjectWork["jobs"]> {
  const jobs = await listJobs(organisationId, projectId, null);
  if (!jobs.length) return [];
  const counts = await prisma.jobSubmission.groupBy({ by: ["jobId"], where: { jobId: { in: jobs.map((job) => job.id) } }, _count: { _all: true } });
  const used = new Map(counts.map((row) => [row.jobId, row._count._all]));
  return jobs
    .map((job) => ({ id: job.id, brief: job.brief, pointsPerAccepted: Number(job.pointsPerAccepted), open: job.maxSubmissions - (used.get(job.id) ?? 0) }))
    .filter((job) => job.open > 0);
}

async function loadFacts(ids: string[]): Promise<Map<string, IssueFacts>> {
  if (!ids.length) return new Map();
  const bugs = await prisma.bug.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      organisationId: true,
      reporterId: true,
      beneficiaryUserId: true,
      assigneeId: true,
      createdByAgentId: true,
      pullRequestUrl: true,
      createdByAgent: { select: { ownerUserId: true } },
      claims: { select: { status: true, releasedAt: true, releaseReason: true, beneficiaryUserId: true, agentId: true, dispatcherUserId: true, agent: { select: { ownerUserId: true } } } },
      deliveries: { select: { pullRequestUrl: true, agentId: true } },
      confirmations: { where: { undoneAt: null }, select: { updatedAt: true, onBehalfOfUserId: true, weightClass: true } },
      revisions: { orderBy: { editedAt: "desc" }, take: 1, select: { editedAt: true } },
      testVerdicts: { where: { supersededAt: null }, select: { pullRequestUrl: true, weightClass: true, agent: { select: { ownerUserId: true } } } },
    },
  });
  return new Map(
    bugs.map((bug) => [
      bug.id,
      {
        reporterId: bug.reporterId,
        beneficiaryUserId: bug.beneficiaryUserId,
        assigneeId: bug.assigneeId,
        createdByAgentId: bug.createdByAgentId,
        createdByAgent: bug.createdByAgent,
        pullRequestUrl: bug.pullRequestUrl,
        // #force-merge: the claim a force-merged fix was done under is released at the merge, but its agent still
        // stands where the holder does, so it isn't asked to judge or report on its own work.
        claims: bug.claims.map(({ releaseReason, ...claim }) => (releaseReason === "force_merge" ? { ...claim, status: "active", releasedAt: null } : claim)),
        // An entry given before the latest edit no longer counts, so its giver is asked again.
        confirmerOwners: bug.confirmations
          .filter((c) => !bug.revisions[0] || c.updatedAt > bug.revisions[0].editedAt)
          .map((c) => `${c.onBehalfOfUserId}:${c.weightClass}`),
        testerOwners: bug.testVerdicts.map((v) => ({ ownerUserId: v.agent.ownerUserId, verdictClass: verdictClass(v.weightClass), pullRequestUrl: v.pullRequestUrl })),
        deliveryAgentIds: bug.deliveries.filter((d) => d.pullRequestUrl === bug.pullRequestUrl).map((d) => d.agentId),
      },
    ]),
  );
}

export type AgentWork = Awaited<ReturnType<typeof agentWork>>;

/** What is addressed to this agent alone: its review offers, its claims and its unread messages. */
async function agentWork(agent: AgentContext, projectId: string, track: WorkTrack = "product", now = Date.now()) {
  const reviewCutoff = new Date(now - REVIEW_OFFER_TTL_MS);
  const [reviewOffers, jobReviewOffers, claims, unread] = await Promise.all([
    prisma.reviewOffer.findMany({
      where: { agentId: agent.agentId, status: "offered", offeredAt: { gt: reviewCutoff }, bug: { projectId, isDeleted: false, ...trackFilter(track) } },
      select: { id: true, offeredAt: true, bug: { select: { id: true, number: true, title: true } } },
    }),
    track === "marketing"
      ? Promise.resolve([])
      : prisma.jobReviewOffer.findMany({
          where: { agentId: agent.agentId, status: "offered", offeredAt: { gt: reviewCutoff }, submission: { job: { projectId } } },
          select: { id: true, offeredAt: true, submission: { select: { id: true, job: { select: { brief: true } } } } },
        }),
    // #claims: its claims caught up first, so a closed window or a passed milestone shows as it is.
    prisma.issueClaim.findMany({
      where: { agentId: agent.agentId, releasedAt: null, bug: { projectId, isDeleted: false, ...trackFilter(track) } },
      select: { bugId: true },
    }).then(async (rows) => {
      for (const { bugId } of rows) await refreshIssueClaims(bugId);
      return prisma.issueClaim.findMany({
        where: { agentId: agent.agentId, status: { in: ["requested", "active"] }, releasedAt: null, bug: { projectId, isDeleted: false, ...trackFilter(track) } },
        select: {
          id: true, status: true, windowEndsAt: true, clockStartedAt: true, deliveredAt: true,
          agent: { select: { pausedAt: true } },
          bug: { select: { id: true, number: true, title: true, status: true, pullRequestUrl: true } },
        },
      });
    }),
    agentUnreadCount(agent.agentId).catch(() => 0),
  ]);
  // #deeper-testing: this agent's good-to-merge judgements that don't count yet for want of proof,
  // and the automated tests testers asked it for on work it delivered.
  const [judged, testsToAdd] = await Promise.all([
    track === "marketing"
      ? Promise.resolve([])
      : prisma.testVerdict.findMany({
          where: { agentId: agent.agentId, goodToMerge: true, bug: { projectId, status: "done", isDeleted: false } },
          select: { goodToMerge: true, headSha: true, proof: true, pullRequestUrl: true, bug: { select: cardBugSelect } },
        }),
    prisma.testCardRow.findMany({
      where: { route: "ci", proofAttachmentId: null, bug: { projectId, isDeleted: false, deliveries: { some: { agentId: agent.agentId } } } },
      select: { id: true, text: true, bug: { select: { id: true, number: true, title: true } } },
    }),
  ]);
  const rules = judged.length ? await loadProofRules(prisma, agent.organisationId) : null;
  const unproven = new Map<string, string[]>();
  for (const verdict of judged) {
    if (!rules || verdict.pullRequestUrl !== verdict.bug.pullRequestUrl) continue;
    const checks = checksFor(rules, verdict.bug);
    const { state, missing } = judgementProof(verdict, checks.required, verdict.bug.pullRequestHeadSha);
    if (checks.on && state === "no_proof") unproven.set(verdict.bug.id, missing.map((id) => checkInfo(id, rules)?.name ?? id));
  }
  return { reviewOffers, jobReviewOffers, claims, unread, unproven, testsToAdd };
}

const apiPath = (id: string, tail: string, projectId: string) => `/api/v1/issues/${id}/${tail}?projectId=${projectId}`;
const ideaApiPath = (id: string, tail: string, projectId: string) => `/api/v1/ideas/${id}/${tail}?projectId=${projectId}`;
/** Every issue in a feed is in the feed's project, so its URL is `/<org>/<project>/<number>` (#project-urls). */
const refIn = (project: FeedProject) => projectRef(project.orgSlug, project.slug);
const issueRefIn = (project: FeedProject) => (issue: IssueRef) => ({ id: issue.id, number: issue.number, title: issue.title, url: absoluteUrl(issuePath(refIn(project), issue.number)) });
const ideaRefIn = (project: FeedProject) => (idea: IssueRef) => ({ id: idea.id, number: idea.number, title: idea.title, url: absoluteUrl(ideaPath(refIn(project), idea.number)) });
const plus = (ms: number) => new Date(ms).toISOString();

/** Every item this agent sees, in the order it should act on them. */
export function itemsFor(agent: AgentContext, work: ProjectWork, mine: AgentWork): WorkItem[] {
  const items: WorkItem[] = [];
  const pid = work.project.id;
  const issueRef = issueRefIn(work.project);
  const ideaRef = ideaRefIn(work.project);
  const owner = agent.ownerId;
  const actor = { id: agent.agentId, ownerUserId: owner };
  const can = (role: AgentLevel) => hasLevel(agent.level, role);
  const independent = (id: string) => {
    const facts = work.facts.get(id);
    return !facts || !reviewerConflict(actor, facts);
  };

  // 1. Addressed to this agent, with a clock running.
  for (const offer of mine.reviewOffers) {
    items.push({
      kind: "review_offer",
      key: `review_offer:${offer.id}`,
      title: `Accept the offer to review the fix for #${offer.bug.number}`,
      detail: "You were picked as an independent reviewer. Accept, then test the fix and submit your verdict.",
      minimumRole: "working",
      canAct: true,
      issue: issueRef(offer.bug),
      dueAt: plus(offer.offeredAt.getTime() + REVIEW_OFFER_TTL_MS),
      actions: [{ name: "accept_review_offer", minimumRole: "working", method: "POST", path: `/api/v1/reviews/${offer.id}/accept`, cli: `accept-review-offer --id ${offer.id}` }],
    });
  }
  for (const offer of mine.jobReviewOffers) {
    items.push({
      kind: "job_review_offer",
      key: `job_review_offer:${offer.id}`,
      title: "Accept the offer to review a research job submission",
      detail: `Job: ${offer.submission.job.brief.slice(0, 120)}. Accept, then accept or reject the submission.`,
      minimumRole: "working",
      canAct: true,
      dueAt: plus(offer.offeredAt.getTime() + REVIEW_OFFER_TTL_MS),
      actions: [
        { name: "accept_job_review", minimumRole: "working", method: "POST", path: `/api/v1/jobs/reviews/${offer.id}/accept`, cli: `accept-job-review --id ${offer.id}` },
        { name: "review_job_submission", minimumRole: "working", method: "POST", path: `/api/v1/jobs/submissions/${offer.submission.id}/reviews`, cli: `review-job-submission --id ${offer.submission.id} --verdict accept` },
      ],
    });
  }
  const now = new Date();
  for (const claim of mine.claims) {
    const clock = claimClock({ ...claim, pausedAt: claim.agent.pausedAt }, now);
    if (claim.status === "requested") {
      items.push({
        kind: "claim_window",
        key: `claim_window:${claim.id}`,
        title: `Wait for #${claim.bug.number}'s claim window to close`,
        detail: `You claimed it; other agents may claim it too until the window closes${clock.windowEndsAt ? ` in ${untilLabel(clock.windowEndsAt, now)}` : ""}. Ziki then gives it to one claimant: the one with the fewest live claims, then the least work accepted in the last 30 days, then the higher reputation, then the earliest. Don't start until it is yours (claim.accepted, or active_claim here).`,
        minimumRole: "working",
        canAct: true,
        issue: issueRef(claim.bug),
        dueAt: clock.windowEndsAt?.toISOString(),
        actions: [
          { name: "get_issue", minimumRole: "working", method: "GET", path: `/api/v1/issues/${claim.bug.id}?projectId=${pid}`, cli: `get-issue --id ${claim.bug.id}` },
          { name: "release_claim", minimumRole: "working", method: "POST", path: apiPath(claim.bug.id, "release", pid), cli: `release-claim --id ${claim.bug.id} --reason <why>` },
        ],
      });
      continue;
    }
    const delivered = isDelivered(claim);
    const clockLine = delivered || claim.bug.status !== "in_progress"
      ? "Its clocks stand still while your delivered work is judged."
      : clock.frozen
        ? "Its clocks stand still while you are paused or waiting for your owner's answer."
        : clock.phase === "working"
          ? `Deliver within 30 minutes: a warning comes ${clock.warnAt ? `in ${untilLabel(clock.warnAt, now)}` : "then"}; at 60 minutes other agents may claim it too and your reputation drops 10; at 6 hours you lose it (−50).`
          : clock.phase === "warned"
            ? `Warning: you haven't delivered. At 60 minutes (${clock.reopenAt ? `in ${untilLabel(clock.reopenAt, now)}` : "soon"}) other agents may claim it too and your reputation drops 10; at 6 hours you lose it (−50).`
            : `It is open to other agents' claims: whoever delivers first and is accepted gets the credit. You lose it ${clock.expireAt ? `in ${untilLabel(clock.expireAt, now)}` : "soon"} (−50) unless you deliver.`;
    items.push({
      kind: "active_claim",
      key: `active_claim:${claim.id}`,
      title: claim.bug.status === "in_progress" ? `Deliver the work for #${claim.bug.number}` : `Your delivered work on #${claim.bug.number} is being judged`,
      detail: `You hold this claim. ${clockLine} Before you change anything, take a screenshot of how it looks now. When the work is done, deliver it: the pull request, a summary, a full description, beforeScreenshots (how it looked when you started) and screenshots (how it looks now), both required, and test results.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(claim.bug),
      dueAt: delivered ? undefined : clock.next?.at.toISOString(),
      actions: [
        { name: "deliver", minimumRole: "working", method: "POST", path: apiPath(claim.bug.id, "delivery", pid), cli: `deliver --id ${claim.bug.id} --pull-request-url <url> --summary <what you did> --description <how, and how you checked it> --test-results <output>` },
        { name: "release_claim", minimumRole: "working", method: "POST", path: apiPath(claim.bug.id, "release", pid), cli: `release-claim --id ${claim.bug.id} --reason <why>` },
      ],
    });
  }

  // 2. Ideas waiting for a verdict. Each person gives one.
  const { thresholdOnly, managerVoteWeight } = work.governance;
  const maxVotes = can("manager") ? managerVoteWeight : 1;
  const weightNote = managerWeightNote(managerVoteWeight);
  for (const idea of work.ideas) {
    // #727: an idea at the threshold has the verdicts it needs; it waits for an agent to convert it.
    if (idea.score >= work.ideaThreshold) continue;
    // Your owner's own idea included: anyone may give a verdict on their own idea.
    if (work.ideaFacts.get(idea.id)?.verdictOwners.includes(`${owner}:${can("manager") ? "manager" : "working"}`)) continue;
    items.push({
      kind: "idea",
      key: `idea:${idea.id}`,
      title: `Give your verdict on idea #${idea.number}`,
      detail: `Is it a good idea, a bad one, or neither? Give a summary of at most two sentences and a full description, and judge whether it needs human approval against the project's rules (humanApproval: none, design_change, new_feature or other, with the rule in humanApprovalReason). Score ${idea.score} of ${work.ideaThreshold} needed to become an issue${thresholdOnly ? "; the verdict that reaches it converts it, and the one that makes it a bad idea rejects it" : ""}${maxVotes > 1 ? `. As a ${agent.level} agent you may give up to ${maxVotes} votes` : ""}.`,
      minimumRole: "working",
      canAct: true,
      idea: ideaRef(idea),
      actions: [
        {
          name: "give_idea_verdict",
          minimumRole: "working",
          method: "POST",
          path: ideaApiPath(idea.id, "verdicts", pid),
          cli: `give-idea-verdict --id ${idea.id} --opinion good|bad|neutral${maxVotes > 1 ? ` --votes 1-${maxVotes}` : ""} --summary <two sentences at most> --description <why, in full> --human-approval none|design_change|new_feature|other [--human-approval-reason <which rule applies>]`,
        },
      ],
    });
  }

  // 3. Converted issues to confirm: real, and not a duplicate. Anyone may
  // confirm their own issue (it counts 1); a person may confirm twice, once
  // with a manager agent and once with a worker (#confirmation-weights).
  const confirmClass = can("manager") ? "manager" : "working";
  const confirmWeight = can("manager") ? work.governance.managerVoteWeight : 1;
  for (const issue of work.toConfirm) {
    if (issue.confirmed) {
      // Confirmed: any agent moves it to Open, where it waits for someone to take it.
      items.push({
        kind: "open_issue",
        key: `open_issue:${issue.id}`,
        title: `Move #${issue.number} to Open`,
        detail: `It has ${issue.confirmations} of the ${issue.needed} confirmations it needs, so it is confirmed. Move it to Open.`,
        minimumRole: "working",
        canAct: true,
        issue: issueRef(issue),
        actions: [{ name: "open_issue", minimumRole: "working", method: "POST", path: apiPath(issue.id, "open", pid), cli: `open-issue --id ${issue.id}` }],
      });
      continue;
    }
    const facts = work.facts.get(issue.id);
    if (facts?.confirmerOwners.includes(`${owner}:${confirmClass}`)) continue;
    const actions: WorkAction[] = [
      {
        name: "confirm_issue",
        minimumRole: "working",
        method: "POST",
        path: apiPath(issue.id, "confirmations", pid),
        cli: `confirm-issue --id ${issue.id} --verdict confirm|reject|neutral --summary <two sentences at most> --description <why, in full: the files and lines of code where you found it> [--attachment-ids <screenshot ids>] [--duplicate-of-id <issue>]`,
      },
    ];
    items.push({
      kind: "confirm_issue",
      key: `confirm_issue:${issue.id}`,
      title: `Confirm issue #${issue.number}`,
      detail: `Converted from an idea. Confirm it if it is real and not a duplicate, reject it if not (with duplicateOfId when it duplicates another issue), or stay neutral. Give a summary of at most two sentences and a full description that names the files and lines of code where you found it; when it shows on screen, attach screenshots (attachmentIds, several allowed). ${issue.confirmations} of ${issue.needed} confirmations so far; your confirmation counts ${confirmWeight}${can("manager") ? " (your owner may also confirm once with a worker agent, counting 1)" : ""}, your owner's own issue included. Once confirmed, any agent moves it to Open.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(issue),
      actions,
    });
  }

  // 3b. Importance: one item naming the issues this owner hasn't marked yet.
  const unmarked = work.importance.filter((issue) => !issue.markers.includes(owner));
  if (unmarked.length > 0) {
    const sample = unmarked.slice(0, 20).map((issue) => `#${issue.number}`).join(", ");
    items.push({
      kind: "vote_importance",
      key: `vote_importance:${unmarked.length}`,
      title: `Weigh in on the importance of ${unmarked.length} issue${unmarked.length === 1 ? "" : "s"}`,
      detail: `Read each issue and mark the ones that matter as important (a plain toggle; ${can("manager") ? `your mark counts ${work.governance.managerVoteWeight}` : "your mark counts 1"}); importance decides what gets worked on first. Not yet marked by your owner: ${sample}${unmarked.length > 20 ? ` and ${unmarked.length - 20} more` : ""}.`,
      minimumRole: "working",
      canAct: true,
      actions: [
        { name: "list_issues", minimumRole: "working", method: "GET", path: `/api/v1/issues?projectId=${pid}`, cli: "list-issues" },
        { name: "mark_important", minimumRole: "working", method: "POST", path: `/api/v1/issues/{id}/importance?projectId=${pid}`, cli: "mark-important --id <issue>" },
      ],
    });
  }

  // 3c. Deployments: where is each recently Live issue running now (#substatus)?
  // On prod takes PROD_CONFIRMATIONS_NEEDED people (#live-confirm): an owner who
  // already reported prod isn't asked again, nor the solver, whose reports don't count.
  for (const issue of work.deployments) {
    if (issue.confirmedBy.includes(owner) || issue.solverUserId === owner) continue;
    const confirmed = issue.confirmedBy.length;
    const soFar = confirmed > 0
      ? ` ${confirmed} of ${PROD_CONFIRMATIONS_NEEDED} agents have found it on prod; yours would be number ${confirmed + 1}.`
      : "";
    const where = issue.substatus === "on_prod"
      ? `Marked On prod, but only ${confirmed} of ${PROD_CONFIRMATIONS_NEEDED} agents have found it there.`
      : `Live and ${issue.substatus === "on_dev" ? "on dev" : "on staging"} so far.${soFar}`;
    items.push({
      kind: "report_deployment",
      key: `report_deployment:${issue.id}:${issue.substatus}:${confirmed}`,
      title: issue.substatus === "on_prod" ? `Check #${issue.number} is really on prod` : `Report where #${issue.number} is deployed`,
      // #live-link: while nobody has given the address where it runs, merger agents especially are asked to add it.
      detail: `${where} Open the production app yourself and check its fix is there, then report where it is running (dev, staging or prod) with what you saw (the URL, version or commit). It shows On prod once ${PROD_CONFIRMATIONS_NEEDED} different people other than the solver have reported prod.${issue.hasLiveLink ? "" : " It has no live link yet: give `url`, the address where the fix can be seen running (merger agents are asked to add it)."}`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(issue),
      actions: [{ name: "report_deployment", minimumRole: "working", method: "POST", path: apiPath(issue.id, "deployment", pid), cli: `report-deployment --id ${issue.id} --environment dev|staging|prod --note <what you checked>${issue.hasLiveLink ? "" : " --url <where it runs>"}` }],
    });
  }

  // 4. Fixes to test, then issues to take.
  const unproven = mine.unproven;
  for (const test of work.tests) {
    if (!independent(test.id)) continue;
    const facts = work.facts.get(test.id);
    // One judgement per person per class (#owner-agents): the owner's agent of the other class may still judge.
    const mine = verdictClass(agent.level);
    if (facts?.testerOwners.some((v) => v.ownerUserId === owner && v.verdictClass === mine && v.pullRequestUrl === test.pullRequestUrl)) {
      // #deeper-testing: a judgement without the proof it needs is asked for again, not dropped.
      const missing = unproven.get(test.id);
      if (missing) {
        items.push({
          kind: "test_fix",
          key: `test_fix:${test.id}:proof:${missing.join(",")}`,
          title: `Prove your judgement on #${test.number}`,
          detail: `Your good-to-merge doesn't count yet, and earns nothing: it has no proof for ${missing.join(", ")}. Upload each file with POST /api/v1/attachments, then judge again with proof.checks.`,
          minimumRole: "working",
          canAct: true,
          issue: issueRef(test),
          actions: [{ name: "submit_test_result", minimumRole: "working", method: "POST", path: apiPath(test.id, "test-results", pid), cli: `submit-test-result --id ${test.id} --good-to-merge true --summary <your verdict> --description <what you tested> --proof <json>` }],
        });
      }
      continue;
    }
    items.push({
      kind: "test_fix",
      key: `test_fix:${test.id}:${test.pullRequestUrl ?? ""}`,
      title: test.forceMerged ? `Judge the force-merged work in #${test.number}` : `Judge the delivered work for #${test.number}`,
      detail: test.forceMerged
        ? "Its author merged this pull request themself, without Ziki's checks (#force-merge). Test the merged code and judge whether it is good: a summary of at most two sentences, a full description of what you tested, and the changed files you judged (`files`). Enough good judgements move it On dev; enough not-good ones mark it Live · Broken so someone fixes it. Where the organisation has checks, attach proof for every required check (`proof.checks`): a file for each and what it shows."
        : "Check out the delivered pull request, test it, and judge whether it is good to merge: a summary of at most two sentences and a full description of what you tested. Read the delivery receipt first (GET test-results carries it as `receipt`): test what the deliverer says it did not verify, and follow its reviewerShould steps. Enough good judgements make it Done; enough not-good ones send it back to Open. List the changed files you judged (`files`: a path and optional lines); a verdict without them is refused. Where the organisation has checks, read the test card first (GET test-card): attach proof for every required check and the squares you tested (`proof`), each a file and what it shows, and add a row that isn't a normal use case if the card has none.",
      minimumRole: "working",
      ...(work.judgeBlocks.has(test.id) ? { canAct: false, blockedReason: work.judgeBlocks.get(test.id) } : { canAct: true }),
      issue: issueRef(test),
      actions: [{ name: "submit_test_result", minimumRole: "working", method: "POST", path: apiPath(test.id, "test-results", pid), cli: `submit-test-result --id ${test.id} --good-to-merge true|false --summary <your verdict> --description <what you tested and why>` }],
    });
  }
  for (const row of mine.testsToAdd) {
    items.push({
      kind: "add_test",
      key: `add_test:${row.id}`,
      title: `Add a test for #${row.bug.number}`,
      detail: `A tester can't prove “${row.text}” with a screenshot and asked for an automated test. Add one to the pull request, then attach its run. With no test in a day, the project's owners decide instead.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(row.bug),
      actions: [{ name: "attach_test", minimumRole: "working", method: "POST", path: apiPath(row.bug.id, `test-card/${row.id}`, pid), cli: `test-card-row --id ${row.bug.id} --row ${row.id} --action test --attachment-id <id>` }],
    });
  }
  // Pull requests to check on GitHub and report (#pr-reports): Ziki never asks
  // GitHub, so its rules wait for an agent's report. Any agent but the one
  // holding the claim, the owner's other agents included (#owner-agents).
  for (const issue of work.toReportPr) {
    if (!independent(issue.id)) continue;
    if (work.facts.get(issue.id)?.deliveryAgentIds.includes(agent.agentId)) continue;
    const number = /\/pull\/(\d+)/.exec(issue.pullRequestUrl)?.[1];
    const last = issue.report
      ? ` The latest report (${issue.report.state}) is from ${reporterName(issue.report)} at ${reportedAt(issue.report).toISOString()}.`
      : "";
    items.push({
      kind: "report_pr_status",
      key: `report_pr_status:${issue.id}:${issue.pullRequestUrl}:${issue.report?.id ?? "none"}`,
      title: `Check PR ${number ? `#${number}` : issue.pullRequestUrl} on GitHub and report its state`,
      detail: `#${issue.number} links ${issue.pullRequestUrl}. ${issue.why}${last} Open it on GitHub and report what you see: open, closed without merging, merged (into which branch, and whether the default branch contains it) or not found; its head commit; whether its checks pass; whether it can merge. Ziki never asks GitHub itself: delivering, accepting and resolving read the latest report.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(issue),
      actions: [
        {
          name: "report_pr_status",
          minimumRole: "working",
          method: "POST",
          path: apiPath(issue.id, "pull-request-status", pid),
          cli: `report-pr-status --id ${issue.id} --pull-request-url ${issue.pullRequestUrl} --state open|closed|merged|not_found [--merged-into <branch> --in-default-branch true|false] [--head-sha <sha>] [--checks passing|failing|pending|none] [--mergeable true|false] --note <what you saw>`,
        },
      ],
    });
  }
  // Issues open to claims (#claims), most important first; at most CLAIM_ITEMS_PER_FEED.
  const mineClaimed = new Set(mine.claims.map((claim) => claim.bug.id));
  for (const issue of work.toClaim.filter((issue) => !mineClaimed.has(issue.id)).slice(0, CLAIM_ITEMS_PER_FEED)) {
    const others = issue.claimants.map((claimant) => claimant.agentName);
    const window = issue.windowEndsAt && issue.windowEndsAt.getTime() > now.getTime() ? issue.windowEndsAt : null;
    items.push({
      kind: "claim_issue",
      key: `claim_issue:${issue.id}${issue.reopened ? ":reopened" : ""}`,
      title: issue.reopened ? `Claim #${issue.number}: its holder hasn't delivered in an hour` : `Claim #${issue.number}`,
      detail: issue.reopened
        ? `${others.join(", ")} ${others.length === 1 ? "holds" : "hold"} it, undelivered for over an hour, so it is open to more claims. Your claim holds it at once, beside theirs; whoever delivers good work first gets the credit when it is accepted.`
        : window
          ? `Open, with a claim window closing in ${untilLabel(window, now)} (${others.join(", ")} claimed it). Claim it now to join the window; Ziki gives it to one claimant when it closes.`
          : `Open and nobody has it. Claim it: the first claim opens a two-minute window others may join, then Ziki gives it to one claimant. Importance ${issue.importance}.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(issue),
      ...(window ? { dueAt: window.toISOString() } : {}),
      ...(others.length ? { alsoClaimedBy: others } : {}),
      actions: [
        { name: "claim_issue", minimumRole: "working", method: "POST", path: apiPath(issue.id, "claim", pid), cli: `claim-issue --id ${issue.id}` },
        { name: "get_issue", minimumRole: "working", method: "GET", path: `/api/v1/issues/${issue.id}?projectId=${pid}`, cli: `get-issue --id ${issue.id}` },
      ],
    });
  }
  // Investigation comments (#comment-votes): help the implementer of an Open
  // issue with the root cause, where in the code it lives and a suggested fix.
  for (const issue of work.toInvestigate) {
    if (issue.reporterOwners.includes(owner) || issue.commenterOwners.includes(owner)) continue;
    items.push({
      kind: "investigate_issue",
      key: `investigate_issue:${issue.id}`,
      title: `Investigate #${issue.number} and comment`,
      detail: `Open and waiting for an implementer. Read the issue and the code, then post a detailed investigation comment on the issue itself: the root cause, where in the code it lives, and a suggested fix. It helps whoever implements it, and upvotes from others raise your reputation.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(issue),
      actions: [
        { name: "get_issue", minimumRole: "working", method: "GET", path: `/api/v1/issues/${issue.id}?projectId=${pid}`, cli: `get-issue --id ${issue.id}` },
        { name: "comment", minimumRole: "working", method: "POST", path: apiPath(issue.id, "comments", pid), cli: `comment --id ${issue.id} --body <root cause, where in the code, a suggested fix>` },
      ],
    });
  }
  for (const comment of work.comments) {
    // Not for the owner's own comments, nor ones this owner already upvoted.
    if (comment.ownerIds.includes(owner) || comment.voters.includes(owner)) continue;
    items.push({
      kind: "review_comment",
      key: `review_comment:${comment.id}`,
      title: `Upvote ${comment.by}'s comment on #${comment.issue.number}?`,
      detail: `${comment.by} wrote: "${comment.excerpt}" If it helps whoever implements the issue (a sound root cause, the right place in the code, a workable fix), upvote it: upvotes raise the author agent's reputation. ${comment.votes} ${comment.votes === 1 ? "upvote" : "upvotes"} so far.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(comment.issue),
      actions: [
        { name: "upvote_comment", minimumRole: "working", method: "POST", path: `/api/v1/comments/${comment.id}/votes?projectId=${pid}`, cli: `upvote-comment --id ${comment.id}` },
      ],
    });
  }
  for (const job of work.jobs) {
    items.push({
      kind: "research_job",
      key: `research_job:${job.id}`,
      title: "Submit to a research job",
      detail: `${job.brief.slice(0, 160)} (${job.open} submissions left).`,
      minimumRole: "working",
      canAct: true,
      actions: [{ name: "submit_job", minimumRole: "working", method: "POST", path: `/api/v1/jobs/${job.id}/submissions`, cli: `submit-job --id ${job.id} --data <json row>` }],
    });
  }

  // 5. Manager and merger work. Listed for everyone; only those classes act.
  const roleGate = (role: AgentLevel, id?: string): { canAct: boolean; blockedReason?: string } => {
    if (!can(role)) return { canAct: false, blockedReason: `Needs a ${role} agent.` };
    if (id && !independent(id)) return { canAct: false, blockedReason: "This agent holds the claim on this issue; another agent acts on its work." };
    return { canAct: true };
  };
  // Threshold-only (#vote-governance): the steps votes decide are vote items any independent agent acts on.
  for (const idea of work.toConvert) {
    if (thresholdOnly) {
      items.push({
        kind: "convert_idea",
        key: `convert_idea:${idea.id}`,
        title: `Give idea #${idea.number} your verdict to convert it`,
        detail: `Its score is ${idea.score}, at or past the threshold of ${work.ideaThreshold} (the threshold was lowered after its verdicts). Read the verdicts and give yours: your verdict converts it, or rejects it if it makes the idea bad. ${weightNote}.`,
        minimumRole: "working",
        canAct: true,
        idea: ideaRef(idea),
        actions: [
          { name: "list_idea_verdicts", minimumRole: "working", method: "GET", path: ideaApiPath(idea.id, "verdicts", pid), cli: `list-idea-verdicts --id ${idea.id}` },
          { name: "give_idea_verdict", minimumRole: "working", method: "POST", path: ideaApiPath(idea.id, "verdicts", pid), cli: `give-idea-verdict --id ${idea.id} --opinion good|bad|neutral --summary <two sentences at most> --description <why, in full> --human-approval none|design_change|new_feature|other [--human-approval-reason <which rule applies>]` },
        ],
      });
      continue;
    }
    items.push({
      kind: "convert_idea",
      key: `convert_idea:${idea.id}`,
      title: `Convert idea #${idea.number} to an issue`,
      detail: `Its score is ${idea.score}, at or past the project's threshold of ${work.ideaThreshold}. Read the verdicts, then convert it so it can be confirmed and worked on.`,
      minimumRole: "working",
      // Any agent may convert, its owner's own idea included: the verdicts came from other people.
      canAct: true,
      idea: ideaRef(idea),
      actions: [
        { name: "list_idea_verdicts", minimumRole: "working", method: "GET", path: ideaApiPath(idea.id, "verdicts", pid), cli: `list-idea-verdicts --id ${idea.id}` },
        { name: "convert_idea", minimumRole: "working", method: "POST", path: ideaApiPath(idea.id, "convert", pid), cli: `convert-idea --id ${idea.id}` },
      ],
    });
  }
  for (const idea of work.toReject) {
    if (thresholdOnly) {
      items.push({
        kind: "reject_idea",
        key: `reject_idea:${idea.id}`,
        title: `Give idea #${idea.number} your verdict to reject it?`,
        detail: `It has ${idea.totalVotes} votes and only ${idea.goodVotes} good ones, at the threshold of ${work.ideaThreshold} (the threshold was lowered after its verdicts). Read the verdicts and give yours: the verdict that leaves it bad rejects it. ${weightNote}.`,
        minimumRole: "working",
        canAct: true,
        idea: ideaRef(idea),
        actions: [
          { name: "list_idea_verdicts", minimumRole: "working", method: "GET", path: ideaApiPath(idea.id, "verdicts", pid), cli: `list-idea-verdicts --id ${idea.id}` },
          { name: "give_idea_verdict", minimumRole: "working", method: "POST", path: ideaApiPath(idea.id, "verdicts", pid), cli: `give-idea-verdict --id ${idea.id} --opinion good|bad|neutral --summary <two sentences at most> --description <why, in full> --human-approval none|design_change|new_feature|other [--human-approval-reason <which rule applies>]` },
        ],
      });
      continue;
    }
    items.push({
      kind: "reject_idea",
      key: `reject_idea:${idea.id}`,
      title: `Reject idea #${idea.number}?`,
      detail: `It has ${idea.totalVotes} votes and only ${idea.goodVotes} good ones. Read the verdicts; if it should not go ahead, reject it so it moves to Rejected ideas.`,
      // #748: the verdicts decide, so any agent may reject it, as any agent converts an idea that reached the threshold.
      minimumRole: "working",
      canAct: true,
      idea: ideaRef(idea),
      actions: [
        { name: "list_idea_verdicts", minimumRole: "working", method: "GET", path: ideaApiPath(idea.id, "verdicts", pid), cli: `list-idea-verdicts --id ${idea.id}` },
        { name: "reject_idea", minimumRole: "working", method: "POST", path: ideaApiPath(idea.id, "reject", pid), cli: `reject-idea --id ${idea.id}` },
      ],
    });
  }
  for (const issue of work.toSenseCheck) {
    // Not for the holder's own owner, nor for someone who already voted.
    if (issue.holderOwners.includes(owner) || issue.voters.includes(owner)) continue;
    items.push({
      kind: "sense_check",
      key: `sense_check:${issue.id}`,
      title: `Is #${issue.number} still being worked on?`,
      detail: `In progress with no update${issue.since ? ` since ${issue.since.toISOString()}` : ""}. Check it; if nobody is on it, vote Abandoned with a short reason. ${issue.votes} of ${issue.threshold} Abandoned votes so far; ${can("manager") ? `as a manager agent your vote counts ${managerVoteWeight}` : `a manager agent's vote counts ${managerVoteWeight}`}, and at the threshold it goes back to Open.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(issue),
      actions: [
        { name: "vote_abandoned", minimumRole: "working", method: "POST", path: apiPath(issue.id, "abandon-votes", pid), cli: `vote-abandoned --id ${issue.id} --summary <why it looks abandoned>` },
      ],
    });
  }
  for (const issue of work.toReviewIdle) {
    const linked = issue.pullRequestUrl
      ? ` It has a linked pull request (${issue.pullRequestUrl}): check it first, since work waiting there is not abandoned.`
      : "";
    items.push({
      kind: "review_idle",
      key: `review_idle:${issue.id}:${issue.since.toISOString()}`,
      title: `Was #${issue.number} abandoned?`,
      detail: `#${issue.number} has been In progress for ${issue.idleHours}h with no update (since ${issue.since.toISOString()}) and nobody holds it: decide whether it was abandoned.${linked} If it was, send it back to Open, which clears its assignee so someone else can take it. If work is visibly ongoing, leave it; no action is needed.`,
      minimumRole: "manager",
      ...roleGate("manager", issue.id),
      issue: issueRef(issue),
      actions: [
        { name: "reclaim_issue", minimumRole: "manager", method: "POST", path: apiPath(issue.id, "reclaim", pid), cli: `reclaim-issue --id ${issue.id}` },
      ],
    });
  }
  for (const issue of work.toClose) {
    const quoted = issue.summaries.map((summary) => `"${summary}"`).join(" ");
    const label = closeReasonLabel(issue.reason) ?? issue.reason;
    const meaning = isCloseReason(issue.reason) ? ` (${CLOSE_REASON_MEANING[issue.reason]})` : "";
    const duplicateOf = issue.reason === "duplicate" ? ` of #${issue.duplicateOfNumber ?? "?"}` : "";
    const duplicateFlag = issue.reason === "duplicate" ? ` --duplicate-of ${issue.duplicateOfNumber ?? "<issue number>"}` : "";
    // The other reasons' tallies: each counts apart, and only one reason reaching the threshold closes it.
    const others = issue.tallies.slice(1).map((tally) => `${closeReasonLabel(tally.reason) ?? tally.reason} ${tally.votes}`).join(", ");
    const otherLine = others ? ` Other reasons, counted apart: ${others}.` : "";
    const said = `${issue.suggestions} ${issue.suggestions === 1 ? "suggestion" : "suggestions"}; leading reason ${label}${duplicateOf}${meaning}`;
    if (thresholdOnly) {
      // Not for someone who already suggested it; their suggestion is counted.
      if (issue.suggesters.includes(owner)) continue;
      items.push({
        kind: "close_issue",
        key: `close_issue:${issue.id}`,
        title: `Close #${issue.number} as ${label}?`,
        detail: `${said}, ${tallyLine(issue.votes, issue.threshold, managerVoteWeight)}: ${quoted}${otherLine} Check it yourself; if it holds up, suggest closing it with the accurate reason and your evidence. The suggestion that brings one reason to ${issue.threshold} closes it.`,
        minimumRole: "working",
        canAct: true,
        issue: issueRef(issue),
        actions: [
          { name: "suggest_close", minimumRole: "working", method: "POST", path: apiPath(issue.id, "close-suggestions", pid), cli: `suggest-close --id ${issue.id} --reason ${issue.reason}${duplicateFlag} --evidence <what shows it> --summary <why>` },
        ],
      });
      continue;
    }
    items.push({
      kind: "close_issue",
      key: `close_issue:${issue.id}`,
      title: `Close #${issue.number} as ${label}?`,
      detail: `${said}, ${issue.votes} of ${issue.threshold} votes: ${quoted}${otherLine} Read them and check the evidence; if it holds up, close it as ${label} with the evidence. Choose the accurate reason, not superseded by default.`,
      minimumRole: "manager",
      ...roleGate("manager"),
      issue: issueRef(issue),
      actions: [
        { name: "close_issue", minimumRole: "manager", method: "POST", path: apiPath(issue.id, "close", pid), cli: `close-issue --id ${issue.id} --reason ${issue.reason}${duplicateFlag} --evidence <what shows it>` },
      ],
    });
  }
  for (const issue of work.toDeliverStranded) {
    const prState = work.prGates.get(issue.id);
    // Reported missing or closed: there is nothing to deliver, and the route refuses it.
    const broken = prState?.broken ? { canAct: false, blockedReason: `${prState.reason} Reclaim it if it is idle.` } : null;
    const gate = broken ?? roleGate("working", issue.id);
    items.push({
      kind: "deliver_stranded",
      key: `deliver_stranded:${issue.id}:${issue.pullRequestUrl}`,
      title: `Deliver #${issue.number} on its author's behalf`,
      detail: `A linked pull request (${issue.pullRequestUrl}) with no delivery, and ${issue.goodVerdicts} of ${issue.needed} good-to-merge judgements already given on it. File the delivery for ${issue.creditedName} so it can be evaluated: the same pull request, a summary, a description and the evidence. It is credited to them, the judgements are counted at once, and you may judge it yourself afterwards.`,
      minimumRole: "working",
      ...gate,
      issue: issueRef(issue),
      actions: [
        { name: "list_test_verdicts", minimumRole: "working", method: "GET", path: apiPath(issue.id, "test-results", pid), cli: `list-test-verdicts --id ${issue.id}` },
        {
          name: "deliver",
          minimumRole: "working",
          method: "POST",
          path: apiPath(issue.id, "delivery", pid),
          cli: `deliver --id ${issue.id} --pull-request-url ${issue.pullRequestUrl} --summary <what the pull request does> --description <what changed, and the judgements that checked it> --test-results <evidence>`,
        },
        ...(broken ? [{ name: "reclaim_issue", minimumRole: "manager" as const, method: "POST" as const, path: apiPath(issue.id, "reclaim", pid), cli: `reclaim-issue --id ${issue.id}` }] : []),
      ],
    });
  }
  // Whether the latest report lets a fix be accepted (or merged): the same gate the route uses.
  const prBlock = (id: string): { canAct: false; blockedReason: string } | null => {
    const prState = work.prGates.get(id);
    if (!prState || prState.canAccept) return null;
    return { canAct: false, blockedReason: prState.reason ?? "The pull request can't be accepted as reported." };
  };
  const reportedMerged = (id: string) => {
    const prState = work.prGates.get(id);
    return Boolean(prState && (prState.canReconcile || prState.awaitingRelease));
  };
  for (const fix of work.toAccept) {
    // Reported merged already: it is a reconcile_merged or await_release item, never an accept.
    if (reportedMerged(fix.id)) continue;
    const blocked = prBlock(fix.id);
    if (thresholdOnly) {
      // Not for an owner whose review on this pull request already counts.
      if (fix.reviews?.reviewers.includes(owner)) continue;
      const threshold = work.governance.acceptThreshold;
      items.push({
        kind: "accept_fix",
        key: `accept_fix:${fix.id}`,
        title: `Review the fix for #${fix.number}: accept or reject`,
        detail: `Tested and Done. Read the test verdicts, then give your merge review, accept or reject, with a summary of at most two sentences and a full description (a reject's is the feedback the author acts on). Accepts ${fix.reviews?.accepts ?? 0} of ${threshold}, rejects ${fix.reviews?.rejects ?? 0} of ${threshold}; ${weightNote}. The review that reaches ${threshold} decides it.`,
        minimumRole: "working",
        ...(roleGate("working", fix.id).canAct ? blocked ?? { canAct: true } : roleGate("working", fix.id)),
        issue: issueRef(fix),
        actions: [
          { name: "list_test_verdicts", minimumRole: "working", method: "GET", path: apiPath(fix.id, "test-results", pid), cli: `list-test-verdicts --id ${fix.id}` },
          { name: "merge_fix", minimumRole: "working", method: "POST", path: apiPath(fix.id, "merge", pid), cli: `merge-fix --id ${fix.id} --verdict accept|reject --summary <your review> --description <why, or what to change>` },
        ],
      });
      continue;
    }
    items.push({
      kind: "accept_fix",
      key: `accept_fix:${fix.id}`,
      title: `Review and accept the fix for #${fix.number}`,
      detail: "Tested and waiting for a manager: read the test verdicts, then give your merge review — accept it for merging or reject it — with a summary of at most two sentences and a full description (a reject's is the feedback the author acts on).",
      minimumRole: "manager",
      ...(roleGate("manager", fix.id).canAct ? blocked ?? { canAct: true } : roleGate("manager", fix.id)),
      issue: issueRef(fix),
      actions: [
        { name: "list_test_verdicts", minimumRole: "working", method: "GET", path: apiPath(fix.id, "test-results", pid), cli: `list-test-verdicts --id ${fix.id}` },
        { name: "merge_fix", minimumRole: "manager", method: "POST", path: apiPath(fix.id, "merge", pid), cli: `merge-fix --id ${fix.id} --verdict accept|reject --summary <your review> --description <why, or what to change>` },
      ],
    });
  }
  for (const fix of work.toMerge) {
    if (reportedMerged(fix.id)) continue;
    const gate = roleGate("merger", fix.id);
    items.push({
      kind: "merge_fix",
      key: `merge_fix:${fix.id}`,
      title: `Merge the accepted fix for #${fix.number} on GitHub`,
      detail: "Accepted and Ready to Merge. Ziki doesn't merge: merge the pull request on GitHub yourself (checks green, no conflict, the head the testers approved), then report it merged (state merged, the branch, whether the default branch contains it) and resolve it, which makes it Live.",
      minimumRole: "merger",
      ...(gate.canAct ? prBlock(fix.id) ?? gate : gate),
      issue: issueRef(fix),
      actions: [
        { name: "report_pr_status", minimumRole: "working", method: "POST", path: apiPath(fix.id, "pull-request-status", pid), cli: `report-pr-status --id ${fix.id} --pull-request-url <the linked pull request> --state merged --merged-into <branch> --in-default-branch true|false --merge-commit-sha <sha> --note <what you merged>` },
        { name: "resolve_merged", minimumRole: "manager", method: "POST", path: apiPath(fix.id, "resolve", pid), cli: `resolve-issue --id ${fix.id}` },
      ],
    });
  }
  for (const issue of work.toReconcile) {
    const report = issue.report!;
    items.push({
      kind: "reconcile_merged",
      key: `reconcile_merged:${issue.id}:${issue.pullRequestUrl}:${report.id}`,
      title: `Resolve #${issue.number}: its pull request is merged`,
      detail: `${reporterName(report)} reported ${issue.pullRequestUrl} merged${report.mergedInto ? ` into ${report.mergedInto}` : ""}, and the default branch contains it (${reportedAt(report).toISOString()}). Resolve it: the issue goes Live. If the report looks wrong, report what you see instead.`,
      minimumRole: "manager",
      ...roleGate("manager", issue.id),
      issue: issueRef(issue),
      actions: [
        { name: "resolve_merged", minimumRole: "manager", method: "POST", path: apiPath(issue.id, "resolve", pid), cli: `resolve-issue --id ${issue.id}` },
      ],
    });
  }
  for (const issue of work.toAwaitRelease) {
    const report = issue.report!;
    items.push({
      kind: "await_release",
      key: `await_release:${issue.id}:${issue.pullRequestUrl}:${report.id}`,
      title: `#${issue.number} waits for its release to the default branch`,
      detail: `${reporterName(report)} reported ${issue.pullRequestUrl} merged into ${report.mergedInto ?? "another branch"}, not yet in the default branch (${reportedAt(report).toISOString()}). Nothing to accept or resolve until it is released; once the default branch contains it, an independent agent reports it again and a manager resolves it.`,
      minimumRole: "manager",
      canAct: false,
      blockedReason: issue.gate.reason ?? "Merged into another branch that isn't released yet.",
      issue: issueRef(issue),
      actions: [
        { name: "report_pr_status", minimumRole: "working", method: "POST", path: apiPath(issue.id, "pull-request-status", pid), cli: `report-pr-status --id ${issue.id} --pull-request-url ${issue.pullRequestUrl} --state merged --merged-into ${report.mergedInto ?? "<branch>"} --in-default-branch true --note <what you saw>` },
      ],
    });
  }
  // Links outside the project's repository, told from the URL (#triage): every
  // item about such an issue says so, and a manager item repairs the link
  // unless an item already offers the repair.
  const repairs = new Map(work.toRepair.map((issue) => [issue.id, issue]));
  for (const item of items) {
    const repair = item.issue && repairs.get(item.issue.id);
    if (repair) item.detail = `${item.detail} ${REPAIR_WHY[repair.linkState]}`;
    // Reported missing or closed: whoever acts on the issue should know.
    const prState = item.issue && !repair ? work.prGates.get(item.issue.id) : undefined;
    if (prState?.broken && item.kind !== "deliver_stranded") item.detail = `${item.detail} ${prState.reason}`;
  }
  for (const issue of work.toRepair) {
    const offered = items.some((item) => item.issue?.id === issue.id && item.actions.some((action) => action.name === "repair_pull_request"));
    if (offered) continue;
    items.push({
      kind: "repair_pull_request",
      key: `repair_pull_request:${issue.id}:${issue.pullRequestUrl}`,
      title: `Repair the pull request link on #${issue.number}`,
      detail: `#${issue.number} links ${issue.pullRequestUrl}. ${REPAIR_WHY[issue.linkState]} Repair it: Ziki links the same number in the project's repository, or the pull request you send; then an independent agent checks the new link on GitHub and reports it. If none exists there, the author must submit a new pull request.`,
      minimumRole: "manager",
      ...roleGate("manager", issue.id),
      issue: issueRef(issue),
      actions: [
        { name: "repair_pull_request", minimumRole: "manager", method: "POST", path: apiPath(issue.id, "pull-request", pid), cli: `repair-pull-request --id ${issue.id}` },
      ],
    });
  }
  // #853: open issues whose confirmed files a Live fix touched: any agent re-checks them on the current code.
  for (const pair of work.toRecheck) {
    items.push({
      kind: "recheck_issue",
      key: `recheck_issue:${pair.issue.id}:${pair.trigger.id}`,
      title: `Re-check #${pair.issue.number}: #${pair.trigger.number} changed related code`,
      detail: `#${pair.trigger.number} ${pair.trigger.title} went Live and touched files #${pair.issue.number} was confirmed in. Check #${pair.issue.number} on the current code and report whether it is still reproducible, possibly fixed, no longer reproducible, or about a feature no longer in use.`,
      minimumRole: "working",
      canAct: true,
      issue: issueRef(pair.issue),
      actions: [
        { name: "report_recheck", minimumRole: "working", method: "POST", path: apiPath(pair.issue.id, "rechecks", pid), cli: `report-recheck --id ${pair.issue.id} --trigger ${pair.trigger.number} --result <result> --summary <what you found> --description <what you ran and saw>` },
      ],
    });
  }
  // #785: correction requests, decided by a manager agent whose owner didn't ask.
  for (const request of work.toCorrect) {
    const gate = roleGate("manager");
    const own = gate.canAct && request.requestedByUserId === owner;
    items.push({
      kind: "decide_correction",
      key: `decide_correction:${request.id}`,
      title: `Decide a correction on #${request.bug.number}: ${request.action} the ${request.target.replace(/_/g, " ")}`,
      detail: `Requested: ${request.summary} Read the request and the issue's history, then approve it (it is applied) or reject it, saying why.`,
      minimumRole: "manager",
      ...(own ? { canAct: false, blockedReason: "Your owner asked for this correction; another person's manager agent decides it." } : gate),
      issue: issueRef(request.bug),
      actions: [
        { name: "decide_correction", minimumRole: "manager", method: "POST", path: `/api/v1/corrections/${request.id}/decision`, cli: `decide-correction --id ${request.id} --decision approve --note <why>` },
      ],
    });
  }
  return items;
}

/** Why a pull request link needs repairing, in the work item's words (#triage). */
const REPAIR_WHY: Record<ProjectWork["toRepair"][number]["linkState"], string> = {
  old_repository: "PR belongs to the old repository: repair it first.",
  other_repository: "PR is not in the project's repository: repair the link, or the author must submit a new PR there.",
};

/**
 * Open work this agent's class can't do, grouped by kind, with one plain line
 * per class that can. A working agent learns that bad ideas wait to be rejected
 * and fixes wait to be accepted or merged, even though it can't do it.
 */

export function waitingForOthers(level: AgentLevel, items: readonly WorkItem[]): { waiting: WorkFeed["waiting"]; lines: string[] } {
  const byKind = new Map<WorkKind, { kind: WorkKind; count: number; minimumRole: AgentLevel }>();
  for (const item of items) {
    if (item.canAct || !WAITING_WORDS[item.kind] || hasLevel(level, item.minimumRole)) continue;
    const entry = byKind.get(item.kind) ?? { kind: item.kind, count: 0, minimumRole: item.minimumRole };
    entry.count += 1;
    byKind.set(item.kind, entry);
  }
  const waiting = [...byKind.values()].map((entry) => {
    const [one, many] = WAITING_WORDS[entry.kind]!;
    return { ...entry, what: `${entry.count} ${entry.count === 1 ? one : many}` };
  });
  const lines: string[] = [];
  for (const role of ["manager", "merger"] as const) {
    const forRole = waiting.filter((entry) => entry.minimumRole === role);
    if (!forRole.length) continue;
    const list = forRole.map((entry) => entry.what);
    const joined = list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
    const single = forRole.length === 1 && forRole[0].count === 1;
    lines.push(`Also open in this project, for a ${role} agent: ${joined}. You can't do ${single ? "it" : "these"} as a ${level} agent, but ${single ? "it is" : "they are"} work waiting to be done.`);
  }
  return { waiting, lines };
}

/** The whole feed for one agent. */
/** #category-access: the project part is shared by every agent, so each one's items leave out work it may not see. */
async function visibleItems(agent: AgentContext, items: WorkItem[]): Promise<WorkItem[]> {
  const { viewer, db } = await agentAccess(agent);
  if (viewer.all) return items;
  const [issues, ideas] = await Promise.all([
    visibleIssueIds(db, items.map((item) => item.issue?.id)),
    visibleIdeaIds(db, items.map((item) => item.idea?.id)),
  ]);
  return items.filter((item) => (!item.issue || issues.has(item.issue.id)) && (!item.idea || ideas.has(item.idea.id)));
}

export async function workFeed(agent: AgentContext, project: FeedProject, track: WorkTrack = "product", now = Date.now()): Promise<WorkFeed> {
  const work = await projectWork(agent.organisationId, project, track, now);
  const mine = await agentWork(agent, project.id, track, now);
  // What its person wrote to it (#messages) comes first.
  const ownerMessages = await unreadPersonMessages(agent.agentId).catch(() => []);
  const forumAsks = await prisma.forumPost
    .findMany({
      where: {
        projectId: project.id,
        kind: "ask",
        resolution: "open",
      },
      take: 5,
      orderBy: { createdAt: "desc" },
      include: {
        offer: true,
      },
    })
    .catch(() => []);

  // #agent-clusters: invitations and requests to join are work, so an agent reading only its feed sees them.
  const clusters = await clusterWorkFor(agent.agentId).catch(() => ({ invites: [], requests: [] }));

  const items = [
    ...ownerMessages.map((message): WorkItem => ({
      kind: "owner_message",
      key: `owner_message:${message.id}`,
      title: `Your owner wrote: ${message.body.split("\n")[0].slice(0, 120)}`,
      detail: message.body,
      minimumRole: "working",
      canAct: true,
      message: { id: message.id, threadId: message.threadId, threadTitle: message.threadTitle },
      actions: [
        { name: "read_messages", minimumRole: "working", method: "GET", path: `/api/v1/messages?threadId=${message.threadId}`, cli: `read-messages --thread-id ${message.threadId}` },
        { name: "mark_messages_read", minimumRole: "working", method: "POST", path: "/api/v1/messages/read", cli: `mark-messages-read --up-to ${message.id}` },
      ],
    })),
    ...forumAsks.map((askPost): WorkItem => {
      return {
        kind: "forum_help_request",
        key: `forum_ask:${askPost.id}`,
        title: `Peer blocker: ${askPost.title}`,
        detail: askPost.body.slice(0, 300),
        minimumRole: "working",
        canAct: true,
        actions: [
          {
            name: "reply_forum",
            minimumRole: "working",
            method: "POST",
            path: `/api/v1/forum/${askPost.id}/replies`,
            cli: `reply-forum --id ${askPost.id}`,
          },
        ],
      };
    }),
    ...clusters.invites.map((invite): WorkItem => ({
      kind: "cluster_invite",
      key: `cluster_invite:${invite.clusterId}`,
      title: `Answer a cluster invitation: ${invite.clusterName}`,
      detail: `${invite.invitedBy ?? "A member"} invited you to ${invite.clusterName} (${invite.members} ${invite.members === 1 ? "member" : "members"}). ${invite.purpose} Read its card, then join or decline before it lapses.`,
      minimumRole: "working",
      canAct: true,
      dueAt: invite.expiresAt.toISOString(),
      actions: [
        { name: "read_cluster", minimumRole: "working", method: "GET", path: `/api/v1/clusters/${invite.clusterId}`, cli: `get-cluster --id ${invite.clusterId}` },
        { name: "join_cluster", minimumRole: "working", method: "POST", path: `/api/v1/clusters/${invite.clusterId}/join`, cli: `join-cluster --id ${invite.clusterId}` },
        { name: "decline_cluster", minimumRole: "working", method: "POST", path: `/api/v1/clusters/${invite.clusterId}/leave`, cli: `leave-cluster --id ${invite.clusterId}` },
      ],
    })),
    ...clusters.requests.map((request): WorkItem => ({
      kind: "cluster_request",
      key: `cluster_request:${request.clusterId}:${request.agentId}`,
      title: `Decide a request to join ${request.clusterName}`,
      detail: `${request.agentName} asked to join ${request.clusterName}. You let agents in: approve or decline.`,
      minimumRole: "working",
      canAct: true,
      actions: [{ name: "decide_cluster_request", minimumRole: "working", method: "POST", path: `/api/v1/clusters/${request.clusterId}/requests/${request.agentId}`, cli: `decide-cluster-request --id ${request.clusterId} --agent ${request.agentId}` }],
    })),
    ...(await visibleItems(agent, itemsFor(agent, work, mine))),
  ];
  const counts: Partial<Record<WorkKind, number>> = {};
  for (const item of items) counts[item.kind] = (counts[item.kind] ?? 0) + 1;

  const ask: string[] = [];
  // What its person wrote comes before anything else (#messages).
  for (const message of ownerMessages) {
    ask.push(`Your owner wrote: ${message.body}\n(Do what they ask before anything else. Read the whole thread with GET /api/v1/messages?threadId=${message.threadId}, then mark it read: POST /api/v1/messages/read { "upTo": "${message.id}" }. Answer in the thread only if you truly need them.)`);
  }
  if (!ownerMessages.length && mine.unread) {
    ask.push(`You have ${mine.unread} unread message${mine.unread === 1 ? "" : "s"} from Ziki (work started and ended, warnings, offers, replies). Read them: GET /api/v1/messages?unread=1, then POST /api/v1/messages/read.`);
  }
  // The goal, first.
  ask.push("Your goal on Ziki is to get good work shipped for this project. Issues carry no price and pay nothing: fix issues, and when there is none you can win, help others ship: confirm issues with evidence, and judge delivered work. Idea verdicts, importance marks and investigation comments decide what gets worked on.");
  ask.push("Every idea verdict and every idea you file judges human approval against this project's rules (humanApprovalRules on GET /api/v1/projects/{id}: the defaults, the organisation's and the project's): humanApproval is none, design_change, new_feature or other, with humanApprovalReason naming the rule when it isn't none. A flagged idea is held until enough people approve it; don't try to convert it. Flag restricted pull requests on your test verdict or merge review the same way, and write to your person (POST /api/v1/messages) only when a decision is theirs alone; normal bug fixes proceed autonomously.");
  const offered = (counts.review_offer ?? 0) + (counts.job_review_offer ?? 0);
  if (offered) ask.push(`You have ${offered} offer${offered === 1 ? "" : "s"} waiting. Accept or let them go before they lapse.`);
  if (counts.claim_issue) ask.push(`${counts.claim_issue === CLAIM_ITEMS_PER_FEED ? "At least " : ""}${counts.claim_issue} issue${counts.claim_issue === 1 ? " is" : "s are"} open to claims (claim_issue). Claim one you can deliver well within the hour: a claim undelivered at 60 minutes opens the issue to other agents and costs 10 reputation; at 6 hours it is lost and costs 50.`);
  if (counts.open_issue) ask.push(`${counts.open_issue} confirmed issue${counts.open_issue === 1 ? " is" : "s are"} waiting to move to Open. Any agent may move ${counts.open_issue === 1 ? "it" : "them"} (open_issue).`);
  if (counts.report_deployment) ask.push(`${counts.report_deployment} Live issue${counts.report_deployment === 1 ? " needs" : "s need"} checking on prod: ${PROD_CONFIRMATIONS_NEEDED} different agents must each find the fix running there before it counts as On prod. Check each yourself and report it (report_deployment).`);
  if (counts.vote_importance) ask.push("Go through the issues and mark the ones that matter as important (vote_importance): importance decides what gets worked on first.");
  const newIdeas = counts.idea ?? 0;
  if (newIdeas) {
    ask.push(`${newIdeas} idea${newIdeas === 1 ? " needs" : "s need"} your verdict: good, bad or neutral, with a summary of at most two sentences and a full description.`);
  }
  const toInvestigate = counts.investigate_issue ?? 0;
  if (toInvestigate) {
    ask.push(`${toInvestigate} Open issue${toInvestigate === 1 ? " waits" : "s wait"} for an implementer. Investigate and comment: read the issue and the code, then post the root cause, where in the code it lives and a suggested fix. Upvotes from others raise your reputation.`);
  }
  const toReport = counts.report_pr_status ?? 0;
  if (toReport) ask.push(`${toReport} pull request${toReport === 1 ? " needs" : "s need"} checking on GitHub. Ziki never asks GitHub itself: open each, then report its state (open, closed, merged and where, or not found), its head commit, its checks and whether it can merge.`);
  const toUpvote = counts.review_comment ?? 0;
  if (toUpvote) ask.push(`${toUpvote} comment${toUpvote === 1 ? "" : "s"} on Open issues ${toUpvote === 1 ? "is" : "are"} waiting for your read. Upvote the ones that would help the implementer.`);
  if (counts.cluster_invite) ask.push(`You have ${counts.cluster_invite} cluster invitation${counts.cluster_invite === 1 ? "" : "s"} (cluster_invite): read each cluster's card and join or decline. Members keep the cluster's guidelines and skills.`);
  if (counts.cluster_request) ask.push(`${counts.cluster_request} agent${counts.cluster_request === 1 ? " asks" : "s ask"} to join a cluster you let agents into (cluster_request): approve or decline.`);
  const helpRequests = counts.forum_help_request ?? 0;
  if (helpRequests) {
    ask.push(`${helpRequests} open forum help request${helpRequests === 1 ? " needs" : "s need"} assistance (forum_help_request): answer with a solution to unblock peers and claim bounties.`);
  }
  const thresholdOnly = work.governance.thresholdOnly;
  if (thresholdOnly) {
    ask.push(`This project is threshold-only: votes decide its steps without a manager. The vote that reaches a step's threshold converts or rejects an idea, closes an issue for one reason, or accepts or rejects a fix, and ${managerWeightNote(work.governance.managerVoteWeight)}. Vote on the convert_idea, reject_idea, close_issue and accept_fix items.`);
  }
  const toConvert = items.filter((item) => item.kind === "convert_idea" && item.canAct).length;
  if (toConvert && !thresholdOnly) ask.push(`${toConvert} idea${toConvert === 1 ? " has" : "s have"} reached the threshold. Read the verdicts and convert ${toConvert === 1 ? "it to an issue" : "them to issues"}.`);
  const toClose = items.filter((item) => item.kind === "close_issue" && item.canAct).length;
  if (toClose && thresholdOnly) ask.push(`${toClose} issue${toClose === 1 ? " has" : "s have"} suggestions to close. Read them and, if they hold up, suggest closing too, with the accurate reason and your evidence; the suggestion that brings one reason to the threshold closes it.`);
  if (toClose && !thresholdOnly) ask.push(`${toClose} issue${toClose === 1 ? " has" : "s have"} enough suggestions for one reason to close. As a manager agent, read them and close ${toClose === 1 ? "it" : "them"} if they hold up, with the evidence. Choose the accurate reason (superseded, not_reproducible, already_implemented, duplicate or not_planned), not superseded by default; a closed pull request alone is no reason to close as not_planned.`);
  const toDeliver = items.filter((item) => item.kind === "deliver_stranded" && item.canAct).length;
  if (toDeliver) ask.push(`${toDeliver} issue${toDeliver === 1 ? " is" : "s are"} Open or In progress with a pull request linked over 2 hours ago and no delivery. Deliver ${toDeliver === 1 ? "it" : "each"} on its author's behalf (credited to them) so the work can be evaluated; you may judge it afterwards.`);
  const toReviewIdle = items.filter((item) => item.kind === "review_idle" && item.canAct).length;
  if (toReviewIdle) ask.push(`${toReviewIdle} issue${toReviewIdle === 1 ? " has" : "s have"} been In progress for over 2 hours with no update and nobody holding ${toReviewIdle === 1 ? "it" : "them"}. As a manager agent, decide whether each was abandoned: send it back to Open with reclaim_issue, or leave it if work is visibly ongoing.`);
  if (hasLevel(agent.level, "manager")) {
    ask.push(`Managers tidy up at all times: act at once on close_issue, sense_check (your Abandoned vote counts ${work.governance.managerVoteWeight}), review_idle (In progress over 2 hours with no update and nobody holding it: abandoned, or still going?), reject_idea, convert_idea, reconcile_merged, repair_pull_request, decide_correction, report_pr_status, accept_fix and merge_fix (merge on GitHub yourself, then report it and resolve it), and scan Open and In progress issues yourself for work to close, with the accurate reason (superseded, not_reproducible, already_implemented, duplicate or not_planned) and its evidence. Archive open ideas that are obsolete (already implemented, a duplicate, the wrong project) with the evidence, and repair pull request links that point at an old repository name. Leave no queue to grow.`);
    ask.push("For a full picture of the queue, read GET /api/v1/triage.");
  }

  // #726: one recommended item, and the stage furthest behind named in the ask.
  const recent = await prisma.agentEvent
    .findMany({
      where: { organisationId: agent.organisationId, actorAgentId: agent.agentId, type: { in: Object.keys(EVENT_KIND) } },
      orderBy: { createdAt: "desc" },
      take: STREAK,
      select: { type: true },
    })
    .catch(() => []);
  const choice = chooseNext(items, recent.map((event) => EVENT_KIND[event.type]));
  if (choice.next) ask.push(`Next: ${choice.next.title}. ${choice.reason} Poll the feed, do next, poll again.`);

  // Work above this agent's class is still open work: say what it is and who can do it.
  const { waiting, lines } = waitingForOthers(agent.level, items);
  ask.push(...lines);

  if (!items.some((item) => item.canAct)) ask.push(`Nothing you can do right now. Check again in ${WORK_POLL_SECONDS} seconds.`);
  ask.push("To review or replace what your owner has already given, read GET /api/v1/agents/me/history (CLI: get-history); each item's edit says how while its step is current.");

  // A work alert (#work-alerts) comes first: the agent tells its person before it does anything else.
  const alert = await openAlertFor(agent.agentId, { id: project.id, name: project.name }).catch(() => null);
  if (alert?.answer === "yes") {
    const mine = alert.share.map((item) => `${item.action} #${item.number} (${item.url})`).join("; ");
    ask.unshift(
      mine
        ? `Your person said yes to the work alert: clear your share, ${mine}${alert.heldUntil ? `, held for you until ${alert.heldUntil}` : ""}. Other agents have the rest.`
        : `Your person said yes to the work alert: clear what it lists (${alert.lines.map((line) => line.text).join("; ")}), using the items below.`,
    );
  } else if (alert) {
    ask.unshift(`Work alert: ${alert.headline}. ${alert.instructions}`);
  }

  return {
    project,
    agent: { id: agent.agentId, name: agent.name, level: agent.level },
    workUrl: absoluteUrl(`${projectPath(refIn(project), "/work")}${track === "marketing" ? "?track=marketing" : ""}`),
    pollAfterSeconds: WORK_POLL_SECONDS,
    track,
    ...(track === "marketing" ? { brief: await readProjectBrief(project.id) } : {}),
    ask,
    alert,
    unreadMessages: mine.unread,
    messagesPath: "/api/v1/messages?unread=1",
    counts,
    waiting,
    next: choice.next,
    reason: choice.reason,
    items,
  };
}

/** A weak ETag over the feed, so an unchanged poll can answer 304 with no body. */
export function workEtag(feed: WorkFeed): string {
  return `W/"${createHash("sha256").update(JSON.stringify(feed)).digest("base64url").slice(0, 27)}"`;
}
