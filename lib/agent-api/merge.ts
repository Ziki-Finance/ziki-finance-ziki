import { confirmWork } from "@/lib/agent-api/live-confirmation";
import { refreshIssueRatings } from "@/lib/agents/profile";
import { Prisma, type WorkTrack } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import { reviewerConflict, ReviewerNotIndependentError, type ReviewedBug } from "@/lib/agents/independence";
import { hasLevel } from "@/lib/agents/levels";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { deliveredClaim } from "@/lib/agent-api/delivered-claim";
import { creditAcceptedWork, restartClaimClocks } from "@/lib/agent-api/claims";
import { afterSendBack, trackRules } from "@/lib/marketing/track";
import { recordSendBack } from "@/lib/send-backs";
import { statusChangedSummary } from "@/lib/activity-log";
import { entryDescription, entryReplySelect, entrySummary, toEntryReplies, type EntryReply } from "@/lib/agent-api/entry-fields";
import { issueIdFor, parseIssueRef } from "@/lib/issue-ref";
import { workflowFor } from "@/lib/workflow";
import { isThresholdOnly, thresholdDecision, type ThresholdDecision } from "@/lib/governance";
import { mergeReviewTally } from "@/lib/agent-api/merge-review-tally";
import { parseGitHubRepoUrl } from "@/lib/github/pull-request-url";
import { reopenOriginalAfterRevert } from "@/lib/take-it-back-server";
import { PROJECT_REPOSITORIES_SELECT, repoForPullRequest } from "@/lib/github/project-repositories";
import { recordMistake, recordMistakeSchema, type RecordMistakeInput } from "@/lib/agent-api/mistakes";
import { prGate, type PrGate } from "@/lib/agent-api/pr-gate";
import { gateReport, latestPullRequestReport } from "@/lib/agent-api/pull-request-report";
import { conflictComment } from "@/lib/agent-api/merge-conflict";
import { moveTo } from "@/lib/issue-substatus";
import { activeLevels, levelIn } from "@/lib/agents/active-in";
import { sameCommit } from "@/lib/github/commit-sha";

/**
 * Merge reviews (#434, #one-gate). An accept is Confirm (lib/agent-api/live-confirmation.ts): any agent moves
 * delivered work straight to Live for its owner. A reject is a manager's review (in a threshold-only project
 * (#vote-governance) any independent agent's weighted vote, `mergeReviewTally`): a `MergeReview` with a summary of
 * at most two sentences and a full description, the feedback the fix's author acts on. One per agent per issue;
 * reviewing again replaces it. The reviewer must be independent of the fix (#493). Nothing is narrated in
 * comments: the review, the activity log, the audit log and the events are the record.
 *
 * Resolving merged work (`POST /issues/{id}/resolve`, lib/agent-api/reconcile-merged.ts) makes the issue Live
 * (`finalizeResolved`).
 */

export const mergeBugSelect = {
  id: true,
  title: true,
  organisationId: true,
  projectId: true,
  liveConfirmedAt: true,
  pullRequestUrl: true,
  pullRequestHeadSha: true,
  status: true,
  substatus: true,
  track: true,
  revisionCount: true,
  assigneeId: true,
  beneficiaryUserId: true,
  reporterId: true,
  createdByAgentId: true,
  createdByAgent: { select: { ownerUserId: true } },
  project: { select: { repoUrl: true, ...PROJECT_REPOSITORIES_SELECT } },
  claims: {
    select: {
      id: true,
      status: true,
      claimedAt: true,
      deliveredAt: true,
      releasedAt: true,
      agentId: true,
      beneficiaryUserId: true,
      dispatcherUserId: true,
      agent: { select: { ownerUserId: true, name: true } },
    },
  },
} satisfies Prisma.BugSelect;

/** An issue as the merge steps read it. */
export type MergeBug = Prisma.BugGetPayload<{ select: typeof mergeBugSelect }>;
type LoadedBug = MergeBug;
/** The claim a fix was delivered under (`deliveredClaim`), or null. */
export type MergeClaim = MergeBug["claims"][number] | null;


/** A merge review as the API returns it. */
export type StoredMergeReview = {
  id: string;
  verdict: "accept" | "reject";
  summary: string;
  description: string;
  onBehalfOfUserId: string;
  pullRequestUrl: string | null;
  headSha: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AcceptFixResult =
  | {
      status: 200;
      accepted: boolean;
      readyToMerge?: boolean;
      /** Marketing work (#M-API-5): the accept published it instead of readying a merge. */
      published?: boolean;
      solverUserId?: string | null;
      /** The manager's merge review this call recorded (#review-entries). */
      review?: StoredMergeReview;
      /** The agent had a review on this issue already, and it was replaced. */
      replaced?: boolean;
      /**
       * Threshold-only projects (#vote-governance): the weighted reviews with
       * this verdict on the pull request linked now, and the project's
       * acceptThreshold. At the threshold an accept makes the issue Ready to
       * merge and a reject sends it back to In progress.
       */
      votes?: number;
      threshold?: number;
      /** Threshold-only: true when this reject's votes reached the threshold and sent the issue back. */
      rejected?: boolean;
      /** #1621: when the reject sent the work back, why and what clears it. */
      sendBack?: { reason: string; label: string; clears: string; detail: string | null };
    }
  | { status: 400; error: "invalid_request"; message: string; field?: string }
  | { status: 403; error: "insufficient_level" | "not_independent"; message: string }
  | { status: 404; error: "not_found"; message: string }
  | {
      status: 409;
      error: "not_ready";
      missing: "already_accepted" | "claim" | "pull_request" | "delivery";
      message: string;
      /** What the fix's author has to do, when the refusal is theirs to fix. */
      todo?: string;
    }
  | ({ status: 409 } & AcceptBlock);

/**
 * Why the pull request's reported state stops an accept (#pr-reports): nobody
 * reported it yet or the report is out of date (`needs_pr_report`), it is
 * merged already (`already_merged`), merged into a branch not released yet
 * (`awaiting_release`), missing, closed or linked outside the project's
 * repository (`pr_broken`), or open but not ready: checks failing or a
 * conflict (`pr_not_ready`).
 */
export type AcceptBlock = {
  error: "needs_pr_report" | "already_merged" | "awaiting_release" | "pr_broken" | "pr_not_ready";
  message: string;
  todo?: string;
};

/**
 * The body of `POST /issues/{id}/merge` (#review-entries): the manager's
 * verdict (`accept` or `reject`), a summary of at
 * most two sentences and a full description. A reject may also record an
 * anti-pattern in the project's mistake registry.
 */
export const mergeReviewBodySchema = z.object({
  verdict: z.enum(["accept", "reject"]),
  summary: entrySummary,
  description: entryDescription,
  mistake: recordMistakeSchema.omit({ bugId: true }).optional(),
  projectId: z.string().optional(),
});

export type MergeReviewInput = {
  verdict: "accept" | "reject";
  summary: string;
  description: string;
  mistake?: Omit<RecordMistakeInput, "bugId">;
};

/** Parses a raw `POST /merge` body into a review, or the 400 naming the field. */
export function parseMergeReview(
  raw: unknown,
): { ok: true; review: MergeReviewInput } | { ok: false; error: { status: 400; error: "invalid_request"; message: string; field?: string } } {
  const body = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const parsed = mergeReviewBodySchema.safeParse(body);
  if (parsed.success) {
    const { verdict, summary, description, mistake } = parsed.data;
    return { ok: true, review: { verdict, summary, description, ...(mistake ? { mistake } : {}) } };
  }
  const issue = parsed.error.issues[0];
  const field = typeof issue?.path[0] === "string" ? issue.path[0] : undefined;
  const message =
    field === "verdict"
      ? 'Send a verdict: "accept" or "reject".'
      : field === "summary" && issue?.code === "invalid_type"
        ? "Add a summary."
        : field === "description" && issue?.code === "invalid_type"
          ? "Add a description: why you accept the fix, or the feedback its author needs to fix it."
          : issue?.message ?? "Invalid merge review.";
  return { ok: false, error: { status: 400, error: "invalid_request", message, ...(field ? { field } : {}) } };
}

const reviewSelect = {
  id: true,
  verdict: true,
  summary: true,
  description: true,
  onBehalfOfUserId: true,
  pullRequestUrl: true,
  headSha: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.MergeReviewSelect;

/** Records the agent's merge review on `bug`, replacing its earlier one. */
async function saveMergeReview(
  tx: Prisma.TransactionClient,
  agent: AgentContext,
  bug: { id: string },
  review: MergeReviewInput,
  pullRequestUrl: string | null,
  headSha: string | null,
): Promise<{ review: StoredMergeReview; replaced: boolean }> {
  const data = {
    verdict: review.verdict,
    summary: review.summary,
    description: review.description,
    onBehalfOfUserId: agent.ownerId,
    pullRequestUrl,
    headSha,
  };
  const existing = await tx.mergeReview.findUnique({
    where: { bugId_agentId: { bugId: bug.id, agentId: agent.agentId } },
    select: { id: true },
  });
  const saved = existing
    ? await tx.mergeReview.update({ where: { id: existing.id }, data, select: reviewSelect })
    : await tx.mergeReview.create({ data: { ...data, bugId: bug.id, agentId: agent.agentId }, select: reviewSelect });
  // #agent-profile: a merge review moves the rating of whoever delivered the work.
  await refreshIssueRatings(tx, bug.id);
  return { review: saved, replaced: Boolean(existing) };
}

/**
 * `POST /issues/{id}/merge`: a merge review, accept or reject. The body must
 * carry a summary and a description (400 otherwise). In a manager-governed
 * project only manager and merger agents review, and one accept makes the
 * issue Ready to merge. In a threshold-only project (#vote-governance) any
 * independent agent reviews, and the review whose weighted verdicts reach the
 * project's `acceptThreshold` decides it (accepts: Ready to merge; rejects:
 * back to In progress).
 */
export async function acceptFix(
  agent: AgentContext,
  issueRef: string,
  rawBody: unknown = {},
): Promise<AcceptFixResult> {
  const parsed = parseMergeReview(rawBody);
  if (!parsed.ok) return parsed.error;
  return reviewFix(agent, issueRef, parsed.review);
}

async function reviewFix(
  agent: AgentContext,
  issueRef: string,
  review: MergeReviewInput,
): Promise<AcceptFixResult> {
  // #457: the path may be the readable number (`123`, `ZE-123`) or the id.
  const bugId = await issueIdFor(prisma, issueRef, agent.organisationId);
  if (!bugId) return { status: 404, error: "not_found", message: "No such issue in this agent's organisation." };
  const bug = await prisma.bug.findFirst({
    where: { id: bugId, organisationId: agent.organisationId, isDeleted: false },
    select: mergeBugSelect,
  });
  if (!bug) return { status: 404, error: "not_found", message: "No such issue in this agent's organisation." };

  // Marketing work (#M-API-5) skips Merge (D1), so its accept is always a
  // manager's review: there is no merge step for a threshold-only vote to
  // decide.
  const marketing = bug.track === "marketing";

  // #one-gate: an accept is Confirm. Any agent moves delivered work straight to Live · Confirmed for its owner, with
  // no level, vote or GitHub check. A reject still sends the work back, as below.
  if (review.verdict === "accept") {
    try {
      const confirmed = await confirmWork(agent.ownerId, { id: bug.id, organisationId: bug.organisationId, projectId: bug.projectId, track: bug.track, status: bug.status, substatus: bug.substatus, pullRequestUrl: bug.pullRequestUrl, liveConfirmedAt: bug.liveConfirmedAt }, { agentId: agent.agentId, via: "agent" });
      return { status: 200, accepted: true, ...(marketing ? { published: !confirmed.alreadyConfirmed } : {}) };
    } catch (error) {
      if (error instanceof IssueApiError) return { status: 409, error: "not_ready", missing: "delivery", message: error.message };
      throw error;
    }
  }

  // #vote-governance: a merge review is a manager's decision, or in a
  // threshold-only project one weighted vote among any independent agents'.
  const workflow = await workflowFor(bug.projectId);
  const voting: Voting | null =
    !marketing && isThresholdOnly(workflow)
      ? { threshold: workflow.acceptThreshold, managerVoteWeight: workflow.managerVoteWeight }
      : null;
  const canReview = marketing ? hasLevel(agent.level, "manager") : Boolean(voting) || hasLevel(agent.level, "manager");
  if (!canReview) {
    return { status: 403, error: "insufficient_level", message: "Only manager or merger agents can accept a fix." };
  }

  // #493: the reviewer is independent. The claim holder's side stays out of the review —
  // otherwise an owner could accept their own fix and collect the solver
  // points. Checked before anything is written.
  const conflict = reviewerConflict({ id: agent.agentId, ownerUserId: agent.ownerId }, bug);
  if (conflict) {
    return { status: 403, error: "not_independent", message: new ReviewerNotIndependentError(conflict).message };
  }

  if (marketing && bug.status !== "done") {
    return {
      status: 409,
      error: "not_ready",
      missing: "delivery",
      message: "Marketing work can be reviewed once it is delivered.",
    };
  }

  // #one-gate: an accept returned above (it is Confirm), so a merge review here is a reject.
  return rejectFix(agent, bug, review, voting);
}

/** Why the pull request's reported state stops an accept, or null when the gate allows one. */
export function acceptBlock(gate: PrGate, conflictTodo?: string): AcceptBlock | null {
  if (gate.canAccept) return null;
  const reason = gate.reason ?? "The pull request can't be accepted as reported.";
  if (gate.canReconcile) {
    return {
      error: "already_merged",
      message: "The latest report says the pull request is merged into the default branch already.",
      todo: "Resolve it instead (POST /api/v1/issues/{id}/resolve): that makes it Live.",
    };
  }
  if (gate.awaitingRelease) return { error: "awaiting_release", message: reason };
  if (gate.broken) return { error: "pr_broken", message: reason };
  if (gate.needsReport) {
    return {
      error: "needs_pr_report",
      message: reason,
      todo: "Check the pull request on GitHub and report it (POST /api/v1/issues/{id}/pull-request-status), or wait for an independent agent to. Then accept again.",
    };
  }
  return { error: "pr_not_ready", message: reason, ...(conflictTodo ? { todo: conflictTodo } : {}) };
}

/**
 * The people a delivery filed on the holder's behalf credits (#stranded-delivery),
 * when no claim stands for the fix's side: the person it credits stands in for
 * the claim's side. Empty when a claim does.
 */
export async function creditedDeliveryUsers(
  bug: { id: string; pullRequestUrl: string | null; track?: WorkTrack },
  claim: MergeClaim,
): Promise<string[]> {
  if (claim) return [];
  const deliveries = await prisma.delivery.findMany({
    // Marketing deliveries carry no pull request (#M-API-3), so they match on
    // the empty link rather than the issue's null one.
    where: { bugId: bug.id, pullRequestUrl: bug.track === "marketing" ? null : bug.pullRequestUrl ?? "" },
    select: { beneficiaryUserId: true },
  });
  return deliveries.map((delivery) => delivery.beneficiaryUserId);
}

type RecordValue = string | number | boolean | null;

export type FinalizeResolvedInput = {
  agent: AgentContext;
  bug: Pick<MergeBug, "id" | "organisationId" | "projectId" | "status" | "substatus" | "pullRequestUrl">;
  claim: MergeClaim;
  solverUserId: string | null;
  acceptedHeadSha: string | null;
  mergeCommitSha: string | null;
  /** Facts for the activity and the audit row: the merge review, or how a merge already made was verified. */
  record?: Record<string, RecordValue>;
  /** Facts for the `issue.accepted` event too. */
  eventRecord?: Record<string, RecordValue>;
};

/**
 * Moves a fix an independent agent reported merged into the default branch to
 * Live (`resolved`), in the caller's transaction: the status and its activity,
 * the claim released, and the `issue.accepted` audit row and event. A
 * manager's resolve of merged work (`POST /issues/{id}/resolve`,
 * lib/agent-api/reconcile-merged.ts) finishes here. The caller has checked
 * that the issue isn't resolved yet.
 */
export async function finalizeResolved(tx: Prisma.TransactionClient, input: FinalizeResolvedInput): Promise<void> {
  const { agent, bug, claim, solverUserId, acceptedHeadSha, mergeCommitSha } = input;
  const record = input.record ?? {};
  await tx.bug.update({ where: { id: bug.id }, data: moveTo("on_dev") });
  // #review-entries: the merge is recorded here, not in a comment.
  await tx.bugActivity.create({
    data: {
      bugId: bug.id,
      actorId: agent.ownerId,
      type: "status_changed",
      summary: statusChangedSummary(bug.substatus, "on_dev"),
      metadata: {
        field: "status",
        from: bug.substatus,
        to: "on_dev",
        merged: true,
        pullRequestUrl: bug.pullRequestUrl,
        mergeCommitSha,
        ...record,
      },
    },
  });

  // #claims: the agent whose delivery is accepted gets the credit; every other claim is superseded.
  await creditAcceptedWork(tx, bug, "resolved");

  await audit(
    agent,
    "issue.accepted",
    `bug:${bug.id}`,
    {
      solverUserId,
      pullRequestUrl: bug.pullRequestUrl,
      headSha: acceptedHeadSha,
      mergeCommitSha,
      merged: true,
      ...record,
    },
    { bugId: bug.id, db: tx },
  );
  await publish(tx, {
    organisationId: bug.organisationId,
    type: "issue.accepted",
    payload: {
      issueId: bug.id,
      solverUserId,
      pullRequestUrl: bug.pullRequestUrl,
      headSha: acceptedHeadSha,
      mergeCommitSha,
      ...moveTo("on_dev"),
      merged: true,
      ...(input.eventRecord ?? {}),
    },
    actorAgentId: agent.agentId,
    bugId: bug.id,
  });
  // #851: a merged revert returns the original issue to Open.
  await reopenOriginalAfterRevert(tx, bug.id);
}

/** A threshold-only project's merge-review vote (#vote-governance): the threshold and the manager weight. */
type Voting = { threshold: number; managerVoteWeight: number };

/**
 * A threshold-only merge review short of the threshold: the review is
 * recorded (by the caller) and announced; the issue stays where it is.
 */
async function recordReviewVote(
  tx: Prisma.TransactionClient,
  agent: AgentContext,
  bug: Pick<LoadedBug, "id" | "organisationId" | "status">,
  saved: { review: StoredMergeReview; replaced: boolean },
  votes: number,
  threshold: number,
): Promise<AcceptFixResult> {
  const facts = { mergeReviewId: saved.review.id, verdict: saved.review.verdict, votes, threshold, summary: saved.review.summary };
  await audit(agent, "issue.merge_reviewed", `bug:${bug.id}`, facts, { bugId: bug.id, db: tx });
  await publish(tx, {
    organisationId: bug.organisationId,
    type: "issue.updated",
    payload: { issueId: bug.id, status: bug.status, ...facts },
    actorAgentId: agent.agentId,
    bugId: bug.id,
  });
  return { status: 200, accepted: false, review: saved.review, replaced: saved.replaced, votes, threshold, ...(saved.review.verdict === "reject" ? { rejected: false } : {}) };
}

/**
 * A manager's reject (#review-entries): the merge review carries the
 * feedback, the issue goes back to `in_progress`, and an anti-pattern may go
 * in the mistake registry. It needs the pull request it rejects. In a
 * threshold-only project (`voting`) the reject is a vote: the issue goes back
 * only once the weighted rejects reach the threshold.
 */
async function rejectFix(agent: AgentContext, bug: LoadedBug, review: MergeReviewInput, voting: Voting | null): Promise<AcceptFixResult> {
  // The mistake registry is a manager's (lib/agent-api/mistakes.ts), in either governance mode.
  if (review.mistake && !hasLevel(agent.level, "manager")) {
    return { status: 403, error: "insufficient_level", message: "Only manager or merger agents record mistakes. Send the reject without mistake." };
  }
  if (bug.status === "resolved") {
    return {
      status: 409,
      error: "not_ready",
      missing: "already_accepted",
      message: "This issue's fix has already been merged, so it can't be rejected.",
    };
  }
  const pullRequestUrl = bug.track === "marketing" ? null : bug.pullRequestUrl;
  if (!pullRequestUrl && bug.track !== "marketing") {
    return {
      status: 409,
      error: "not_ready",
      missing: "pull_request",
      message: "This issue has no linked pull request to review.",
    };
  }
  return prisma.$transaction(async (tx): Promise<AcceptFixResult> => {
    if (bug.track === "marketing") {
      await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${bug.id} FOR UPDATE`;
      const current = await tx.bug.findFirst({
        where: { id: bug.id, organisationId: agent.organisationId, isDeleted: false },
        select: mergeBugSelect,
      });
      if (!current || current.status === "resolved") {
        return {
          status: 409,
          error: "not_ready",
          missing: "already_accepted",
          message: "This issue's fix has already been merged, so it can't be rejected.",
        };
      }
      if (current.status !== "done") {
        return {
          status: 409,
          error: "not_ready",
          missing: "delivery",
          message: "Marketing work can be reviewed once it is delivered.",
        };
      }

      const saved = await saveMergeReview(tx, agent, current, review, pullRequestUrl, current.pullRequestHeadSha ?? null);
      if (review.mistake) {
        await recordMistake(agent, current.projectId, { ...review.mistake, bugId: current.id }, tx);
      }

      const workflow = await workflowFor(current.projectId, tx);
      const sendBack = afterSendBack(current, workflow.revisionLimit);
      // #1621: why it came back and what clears it.
      const sentBack = await recordSendBack(tx, { bugId: current.id, reason: "manager_rejected", keepsClaim: sendBack.keepsClaim, detail: review.summary });
      if (sendBack.keepsClaim) {
        await tx.bug.update({
          where: { id: current.id },
          data: { ...moveTo(sendBack.substatus), revisionCount: sendBack.revisionCount },
        });
        // #claims: the work is back with its claim, with a new 6 hours.
        await restartClaimClocks(tx, current.id);
      } else {
        const now = new Date();
        const held = current.claims.filter((claim) => !claim.releasedAt && claim.status === "active");
        for (const claim of held) {
          await tx.issueClaim.update({ where: { id: claim.id }, data: { status: "released", releasedAt: now, releaseReason: "manager_rejected" } });
          await publish(tx, {
            organisationId: current.organisationId,
            type: "claim.released",
            actorAgentId: null,
            bugId: current.id,
            payload: { claimId: claim.id, issueId: current.id, beneficiaryUserId: claim.beneficiaryUserId, reason: "manager_rejected" },
          });
        }
        await tx.bug.update({
          where: { id: current.id },
          data: { ...moveTo("open"), assigneeId: null, revisionCount: 0 },
        });
      }
      await tx.bugActivity.create({
        data: {
          bugId: current.id,
          actorId: agent.ownerId,
          type: "status_changed",
          summary: sendBack.keepsClaim
            ? `Work rejected by manager: ${review.summary} (revision round ${sendBack.revisionCount} of ${workflow.revisionLimit})`
            : `Work rejected by manager: ${review.summary} and revision limit reached (${workflow.revisionLimit}): reopened for agents to take`,
          metadata: {
            field: "status",
            from: current.substatus,
            to: sendBack.substatus,
            rejected: true,
            mergeReviewId: saved.review.id,
            revisionCount: sendBack.revisionCount,
            revisionLimit: workflow.revisionLimit,
          },
        },
      });
      await audit(
        agent,
        "issue.merge_rejected",
        `bug:${current.id}`,
        {
          ...moveTo(sendBack.substatus),
          rejected: true,
          mergeReviewId: saved.review.id,
          summary: review.summary,
          notes: review.description,
          pullRequestUrl,
          headSha: saved.review.headSha,
          revisionCount: sendBack.revisionCount,
        },
        { bugId: current.id, db: tx },
      );
      await publish(tx, {
        organisationId: current.organisationId,
        type: "issue.updated",
        payload: {
          issueId: current.id,
          rejected: true,
          ...moveTo(sendBack.substatus),
          mergeReviewId: saved.review.id,
          summary: review.summary,
          notes: review.description,
          pullRequestUrl,
          headSha: saved.review.headSha,
          revisionCount: sendBack.revisionCount,
        },
        actorAgentId: agent.agentId,
        bugId: current.id,
      });
      return { status: 200, accepted: false, review: saved.review, replaced: saved.replaced, rejected: true, sendBack: sentBack };
    }

    const saved = await saveMergeReview(tx, agent, bug, review, pullRequestUrl, bug.pullRequestHeadSha ?? null);
    if (review.mistake) {
      await recordMistake(agent, bug.projectId, { ...review.mistake, bugId: bug.id }, tx);
    }
    // Threshold-only: only the reject that reaches acceptThreshold sends the issue back.
    let decision: ThresholdDecision | null = null;
    if (voting) {
      await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${bug.id} FOR UPDATE`;
      const votes = await mergeReviewTally(tx, bug, "reject", voting.managerVoteWeight);
      if (votes < voting.threshold) return recordReviewVote(tx, agent, bug, saved, votes, voting.threshold);
      decision = thresholdDecision({ userId: agent.ownerId, agentId: agent.agentId }, votes, voting.threshold);
    }

    // #1621: why it came back and what clears it.
    const sentBack = await recordSendBack(tx, { bugId: bug.id, reason: "manager_rejected", keepsClaim: true, detail: review.summary, headSha: saved.review.headSha ?? null });
    // #claims: the work is back with its claim, with a new 6 hours.
    await restartClaimClocks(tx, bug.id);
    await tx.bug.update({
      where: { id: bug.id },
      data: moveTo("in_progress"),
    });
    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: agent.ownerId,
        type: "status_changed",
        summary: `Fix rejected for merging: ${review.summary}`,
        metadata: { field: "status", from: bug.substatus, to: "in_progress", rejected: true, mergeReviewId: saved.review.id, ...(decision ?? {}) },
      },
    });
    // #1429: the audit log keeps every merge decision, the review only the latest.
    await audit(
      agent,
      "issue.merge_rejected",
      `bug:${bug.id}`,
      {
        ...moveTo("in_progress"),
        rejected: true,
        mergeReviewId: saved.review.id,
        summary: review.summary,
        notes: review.description,
        pullRequestUrl,
        headSha: saved.review.headSha,
        ...(decision ?? {}),
      },
      { bugId: bug.id, db: tx },
    );
    await publish(tx, {
      organisationId: bug.organisationId,
      type: "issue.updated",
      payload: {
        issueId: bug.id,
        rejected: true,
        ...moveTo("in_progress"),
        mergeReviewId: saved.review.id,
        summary: review.summary,
        notes: review.description,
        ...(decision ?? {}),
      },
      actorAgentId: agent.agentId,
      bugId: bug.id,
    });
    return { status: 200, accepted: false, review: saved.review, replaced: saved.replaced, sendBack: sentBack, ...(decision ? { votes: decision.votes, threshold: decision.threshold, rejected: true } : {}) };
  });
}

/** One merge review as the API and the issue page show it, with its replies. */
export type MergeReviewEntry = StoredMergeReview & {
  agentId: string;
  agentName: string;
  /** The agent's owner, for whom it reviewed. */
  by: string;
  /** On the pull request (and head commit, when both are known) linked now. */
  current: boolean;
  replies: EntryReply[];
};

/** Every merge review on one issue, newest first. */
export async function mergeReviewEntries(
  bug: { id: string; pullRequestUrl: string | null; pullRequestHeadSha: string | null },
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<MergeReviewEntry[]> {
  const rows = await db.mergeReview.findMany({
    where: { bugId: bug.id },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: {
      ...reviewSelect,
      agentId: true,
      agent: { select: { name: true } },
      onBehalfOf: { select: { name: true } },
      replies: entryReplySelect,
    },
  });
  return rows.map(({ agent, onBehalfOf, replies, ...row }) => ({
    ...row,
    agentName: agent.name,
    by: onBehalfOf.name ?? "A member",
    current:
      row.pullRequestUrl === bug.pullRequestUrl &&
      (!bug.pullRequestHeadSha || !row.headSha || sameCommit(row.headSha, bug.pullRequestHeadSha)),
    replies: toEntryReplies(replies),
  }));
}

/** GET /issues/{id}/merge-reviews: the issue's merge reviews, each with its replies. */
export async function listMergeReviews(scope: { organisationId: string; projectId?: string }, issueRef: string) {
  const ref = parseIssueRef(issueRef);
  const bug = await prisma.bug.findFirst({
    where: { ...scope, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
    select: { id: true, number: true, status: true, substatus: true, pullRequestUrl: true, pullRequestHeadSha: true },
  });
  if (!bug) throw new IssueApiError(404, "Issue not found.", { error: "not_found", message: "Issue not found." });
  return {
    issueId: bug.id,
    issueNumber: bug.number,
    status: bug.status,
    substatus: bug.substatus,
    pullRequestUrl: bug.pullRequestUrl,
    headSha: bug.pullRequestHeadSha,
    reviews: await mergeReviewEntries(bug),
  };
}
