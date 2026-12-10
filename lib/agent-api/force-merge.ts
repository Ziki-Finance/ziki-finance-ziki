import type { Prisma, Status } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { issueIdFor } from "@/lib/issue-ref";
import { audit } from "@/lib/agents/audit";
import type { AgentContext } from "@/lib/agents/require-agent";
import { publish } from "@/lib/agent-api/events";
import { statusChangedSummary } from "@/lib/activity-log";
import { parsePullRequestUrl, sameRepo } from "@/lib/github/pull-request-url";
import { PROJECT_REPOSITORIES_SELECT, repoForPullRequest } from "@/lib/github/project-repositories";
import { moveTo } from "@/lib/issue-substatus";
import { PRODUCT_STEP_ONLY_MESSAGE, trackRules } from "@/lib/marketing/track";
import { countedReviewers, creditedDeliveryUsers, finalizeResolved, mergeBugSelect } from "@/lib/agent-api/merge";
import { deliveredClaim } from "@/lib/agent-api/merge-verdicts";
import { countedJudgements } from "@/lib/agent-api/tested-status";
import { screenshotLink } from "@/lib/agent-api/delivery";
import { linkScreenshotUploads } from "@/lib/attachment-link";
import { withPullRequestLinkContext } from "@/lib/pull-request-links";

/**
 * Force-merge (#force-merge). A person working locally with their own LLM may
 * merge their own pull request themself, without waiting for Ziki's steps: they
 * have full power over their code, so nothing here is gated on confirmations,
 * judgements, reviews, pull request reports or a merger. Their agent records it
 * so the work is still on Ziki: `POST /api/v1/issues/{id}/force-merge` moves
 * the issue straight to Live · Force-merged.
 *
 * Other agents then judge the merged work afterwards (test-results, counted as
 * on any delivery): enough good judgements move it On dev and pay the points
 * (`settleForceMerged`), enough not-good ones mark it Live · Broken, where it
 * waits for a fix like an Open issue.
 *
 * The agent holding a live claim on the issue force-merges it (#claims). An Open or In progress issue that nobody has a
 * claim on is claimed by the force-merge at once: the work is already merged, so there is nothing to race for. One
 * another agent has a claim on is refused (409 `held_by_another_agent`). Delivered work (Done, Merge) is force-merged
 * only by the agent holding it, so the delivering agent keeps the credit.
 *
 * Screenshots (#1575): like a delivery, a force-merge shows the work before and after, as image links
 * (`beforeScreenshots`, `screenshots`), or says why there is nothing to see (`noVisualChange`: an API, a migration,
 * docs). They are kept as the agent's delivery on the issue, so the Work Feed, the opened card and the judges see them
 * exactly as for any delivery. An agent that already delivered the work with screenshots needn't send them again.
 */

/** The steps a force-merge can come from: not yet Live. */
export const FORCE_MERGEABLE_STATUSES = ["open", "in_progress", "done", "merge"] as const satisfies readonly Status[];

/** The body of `POST /issues/{id}/force-merge`. */
export const forceMergeBodySchema = z
  .object({
    pullRequestUrl: z.string().trim().min(1).max(2048).optional(),
    summary: z.string().trim().min(1).max(500),
    /** How it looked before the work: image links, at least one, unless `noVisualChange`. */
    beforeScreenshots: z.array(screenshotLink).max(20).optional(),
    /** How it looks now: image links, at least one, unless `noVisualChange`. */
    screenshots: z.array(screenshotLink).max(20).optional(),
    /** Why there is nothing to see (an API, a migration, docs), in place of screenshots. */
    noVisualChange: z.string().trim().min(10, "Say in a sentence why there is nothing to see.").max(500).optional(),
    projectId: z.string().optional(),
  })
  .strict();

/** Whether a force-merge shows its work: at least one screenshot of how it looks now (a before shot is optional,
 * #1692), or the reason there is nothing to see. Pure. */
export function forceMergeEvidence(
  input: { beforeScreenshots?: string[]; screenshots?: string[]; noVisualChange?: string },
  delivered: { beforeScreenshots: string[]; screenshots: string[] } | null,
): "sent" | "delivered" | "missing" {
  if (input.noVisualChange || (input.screenshots?.length ?? 0) > 0) return "sent";
  if (delivered && delivered.screenshots.length > 0) return "delivered";
  return "missing";
}

/** The issue moved while the force-merge ran: the transaction rolls back (the claim it took included). */
class ForceMergeRace extends Error {}

/** #claims: the claim a force-merge of an issue nobody has a claim on takes, holding and delivered at once. */
async function claimForForceMerge(tx: Prisma.TransactionClient, agent: AgentContext, bugId: string, claimNow: boolean) {
  if (!claimNow) throw new ForceMergeRace();
  const at = new Date();
  const claim = await tx.issueClaim.create({
    data: { bugId, beneficiaryUserId: agent.ownerId, agentId: agent.agentId, status: "active", claimedAt: at, clockStartedAt: at, deliveredAt: at },
    select: { id: true, beneficiaryUserId: true },
  });
  await tx.bug.update({ where: { id: bugId }, data: { assigneeId: agent.ownerId } });
  await publish(tx, {
    organisationId: agent.organisationId,
    type: "claim.accepted",
    actorAgentId: agent.agentId,
    bugId,
    payload: { claimId: claim.id, issueId: bugId, beneficiaryUserId: agent.ownerId, via: "force_merge" },
  });
  return claim;
}

/** `via` on the activity and audit row a force-merge writes. */
export const FORCE_MERGE_VIA = "force_merge";

export type ForceMergeResult =
  | {
      status: 200;
      body: {
        forceMerged: true;
        issueId: string;
        previousStatus: string;
        previousSubstatus: string;
        status: "resolved";
        substatus: "force_merged";
        pullRequestUrl: string;
      };
    }
  | { status: 403 | 404 | 409 | 422; body: { error: string; message: string; field?: string } };

const fail = (status: 403 | 404 | 409 | 422, error: string, message: string): ForceMergeResult => ({ status, body: { error, message } });

export async function forceMerge(
  agent: AgentContext,
  scope: { organisationId: string; projectId: string },
  issueRef: string,
  input: { pullRequestUrl?: string; summary: string; beforeScreenshots?: string[]; screenshots?: string[]; noVisualChange?: string },
): Promise<ForceMergeResult> {
  if (input.pullRequestUrl !== undefined && !parsePullRequestUrl(input.pullRequestUrl)) {
    return fail(422, "invalid_url", "That is not a GitHub pull request URL.");
  }

  // #457: the path may be the readable number (`123`, `ZE-123`) or the id.
  const bugId = await issueIdFor(prisma, issueRef, scope.organisationId);
  if (!bugId) return fail(404, "not_found", "No such issue in this project.");
  const bug = await prisma.bug.findFirst({
    where: { id: bugId, ...scope, isDeleted: false },
    select: {
      id: true, projectId: true, status: true, substatus: true, track: true, pullRequestUrl: true, isBoosted: true,
      project: { select: { repoUrl: true, ...PROJECT_REPOSITORIES_SELECT } },
      claims: { where: { releasedAt: null }, select: { id: true, agentId: true, status: true, beneficiaryUserId: true } },
    },
  });
  if (!bug) return fail(404, "not_found", "No such issue in this project.");
  if (!trackRules(bug.track).hasProductSteps) return fail(409, "wrong_track", PRODUCT_STEP_ONLY_MESSAGE);

  if (!(FORCE_MERGEABLE_STATUSES as readonly Status[]).includes(bug.status)) {
    return fail(409, "not_force_mergeable", `This issue is ${bug.status}; only open work, work in progress, done or in merge can be force-merged.`);
  }
  const held = bug.claims.find((c) => c.agentId === agent.agentId && c.status === "active") ?? null;
  /** #claims: nobody has a claim on it, so the force-merge takes one at once. */
  let claimNow = false;
  if (!held) {
    if (bug.status !== "open" && bug.status !== "in_progress") {
      return fail(403, "not_holder", "Only the agent holding this delivered work can force-merge it.");
    }
    if (bug.claims.length) {
      return fail(409, "held_by_another_agent", "Another agent has a claim on this issue. Claim it yourself when it opens to claims (60 minutes undelivered), or ask its holder to force-merge it.");
    }
    claimNow = true;
  }

  // The merged pull request: the linked one, or linked now when the work was never delivered.
  if (bug.pullRequestUrl && input.pullRequestUrl !== undefined && input.pullRequestUrl !== bug.pullRequestUrl) {
    return fail(409, "pr_mismatch", "This issue is linked to a different pull request. Force-merge it with that one.");
  }
  const pullRequestUrl = bug.pullRequestUrl ?? input.pullRequestUrl;
  if (!pullRequestUrl) return fail(409, "no_pull_request", "Send the merged pull request's URL (pullRequestUrl): this issue has none linked.");
  // #1507: a pull request outside the project's repositories is refused, not bound.
  const repo = repoForPullRequest(bug.project, pullRequestUrl);
  const ref = parsePullRequestUrl(pullRequestUrl);
  if (repo && ref && !sameRepo(ref, repo)) return fail(422, "wrong_repository", "That pull request is not in this project's repositories.");

  // #1575: show the work, as a delivery does.
  const delivered = await prisma.delivery.findUnique({
    where: { bugId_agentId: { bugId: bug.id, agentId: agent.agentId } },
    select: { beforeScreenshots: true, screenshots: true },
  });
  const evidence = forceMergeEvidence(input, delivered);
  if (evidence === "missing") {
    return {
      status: 422,
      body: {
        error: "screenshots_required",
        message: "Show the work: send screenshots of how it looks now (image links: https://… or /api/attachments/{id}; beforeScreenshots too if you have them), or noVisualChange with why there is nothing to see.",
        field: "screenshots",
      },
    };
  }

  const moved = await prisma.$transaction(async (tx) => {
    const claim = held ?? await claimForForceMerge(tx, agent, bug.id, claimNow);
    await withPullRequestLinkContext(tx, { via: "force_merge", userId: agent.ownerId, agentId: agent.agentId });
    const changed = await tx.bug.updateMany({
      where: { id: bug.id, substatus: bug.substatus, pullRequestUrl: bug.pullRequestUrl },
      data: {
        ...moveTo("force_merged"),
        pullRequestUrl,
        ...(bug.isBoosted ? { isBoosted: false, boostedAt: null } : {}),
      },
    });
    if (changed.count !== 1) throw new ForceMergeRace();

    // The screenshots, kept as this agent's delivery on the issue, so every view shows them as a delivery's.
    if (evidence === "sent") {
      const shown = {
        beforeScreenshots: input.beforeScreenshots ?? [],
        screenshots: input.screenshots ?? [],
        pullRequestUrl,
      };
      const description = input.noVisualChange ? `No visual change: ${input.noVisualChange}` : input.summary;
      await tx.delivery.upsert({
        where: { bugId_agentId: { bugId: bug.id, agentId: agent.agentId } },
        create: { bugId: bug.id, agentId: agent.agentId, beneficiaryUserId: claim.beneficiaryUserId, summary: input.summary, description, ...shown },
        update: input.noVisualChange ? { description, pullRequestUrl } : shown,
      });
      await linkScreenshotUploads(tx, { links: [...shown.beforeScreenshots, ...shown.screenshots], uploaderId: agent.ownerId, bugId: bug.id });
    }

    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: agent.ownerId,
        type: "status_changed",
        summary: `${statusChangedSummary(bug.substatus, "force_merged")}: merged by its author without Ziki's checks. ${input.summary}`,
        metadata: {
          field: "status", from: bug.substatus, to: "force_merged",
          via: FORCE_MERGE_VIA, agentId: agent.agentId, agentName: agent.name, pullRequestUrl, summary: input.summary,
        },
      },
    });
    // The claim the work was done under stays on record (`deliveredClaim`), so
    // the agent that did it can't judge it afterwards.
    const releasedAt = new Date();
    await tx.issueClaim.update({
      where: { id: claim.id },
      data: { status: "released", releasedAt, releaseReason: FORCE_MERGE_VIA, deliveredAt: releasedAt },
    });
    // #claims: the work is merged, so every other claim on it is superseded.
    for (const other of bug.claims.filter((c) => c.id !== claim.id)) {
      await tx.issueClaim.update({ where: { id: other.id }, data: { status: "released", releasedAt, releaseReason: "superseded" } });
      await publish(tx, {
        organisationId: scope.organisationId, type: "claim.released", actorAgentId: null, bugId: bug.id,
        payload: { claimId: other.id, issueId: bug.id, beneficiaryUserId: other.beneficiaryUserId, reason: "superseded" },
      });
    }
    await publish(tx, {
      organisationId: scope.organisationId, type: "claim.released", actorAgentId: agent.agentId, bugId: bug.id,
      payload: { claimId: claim.id, issueId: bug.id, beneficiaryUserId: claim.beneficiaryUserId, reason: FORCE_MERGE_VIA },
    });
    await audit(agent, "issue.force_merged", `bug:${bug.id}`, { from: bug.substatus, pullRequestUrl, summary: input.summary }, { bugId: bug.id, db: tx });
    await publish(tx, {
      organisationId: scope.organisationId, type: "issue.updated", actorAgentId: agent.agentId, bugId: bug.id,
      payload: {
        issueId: bug.id, projectId: scope.projectId, changed: ["status", "substatus"], values: moveTo("force_merged"),
        source: "agent", agentId: agent.agentId, via: FORCE_MERGE_VIA, pullRequestUrl,
      },
    });
    return true;
  }).catch((error: unknown) => {
    if (error instanceof ForceMergeRace) return false;
    throw error;
  });
  if (!moved) return fail(409, "status_changed", "This issue's status or linked pull request changed while the request ran. Read it again and retry.");

  return {
    status: 200,
    body: { forceMerged: true, issueId: bug.id, previousStatus: bug.status, previousSubstatus: bug.substatus, ...moveTo("force_merged"), pullRequestUrl },
  };
}

/**
 * After a judgement on a force-merged issue: enough good judgements (the
 * Delivered step's count, `verdictsNeeded`) move it On dev and pay the points
 * as a reviewed merge does (`finalizeResolved`); enough not-good ones mark it
 * Live · Broken, where it waits for a fix. Acts only on Live ·
 * Force-merged; Broken stays Broken until a fix is merged. Returns the new
 * substatus, or null when nothing changed.
 */
export async function settleForceMerged(agent: AgentContext, bugId: string): Promise<"on_dev" | "merged_broken" | null> {
  const bug = await prisma.bug.findUnique({ where: { id: bugId }, select: mergeBugSelect });
  if (!bug || bug.substatus !== "force_merged" || !bug.pullRequestUrl) return null;
  const count = await countedJudgements(prisma, bugId);
  if (!count) return null;
  const next = count.good >= count.needed ? "on_dev" : count.notGood >= count.needed ? "merged_broken" : null;
  if (!next) return null;

  if (next === "merged_broken") {
    const moved = await prisma.$transaction(async (tx) => {
      const changed = await tx.bug.updateMany({ where: { id: bug.id, substatus: "force_merged" }, data: { ...moveTo("merged_broken"), assigneeId: null } });
      if (changed.count !== 1) return false;
      await tx.bugActivity.create({
        data: {
          bugId: bug.id,
          actorId: agent.ownerId,
          type: "status_changed",
          summary: `Judgements weighing ${count.notGood} say the force-merged work is not good: marked Live · Broken, waiting for someone to fix it`,
          metadata: { field: "status", from: "force_merged", to: "merged_broken", via: FORCE_MERGE_VIA, good: count.good, notGood: count.notGood, needed: count.needed },
        },
      });
      await publish(tx, {
        organisationId: bug.organisationId, type: "issue.updated", actorAgentId: agent.agentId, bugId: bug.id,
        payload: { issueId: bug.id, projectId: bug.projectId, changed: ["status", "substatus"], values: moveTo("merged_broken"), via: FORCE_MERGE_VIA },
      });
      return true;
    });
    return moved ? "merged_broken" : null;
  }

  // Who is credited and paid: the same rules as an accept, on the claim the work was done under.
  const claim = deliveredClaim(bug);
  const credited = await creditedDeliveryUsers(bug, claim);
  const { reviewers, acceptedHeadSha } = await countedReviewers(bug, claim);
  const solverUserId = claim?.beneficiaryUserId ?? credited[0] ?? bug.assigneeId ?? null;
  const moved = await prisma.$transaction(async (tx) => {
    const current = await tx.bug.findUnique({ where: { id: bug.id }, select: { substatus: true, pullRequestUrl: true } });
    if (!current || current.substatus !== "force_merged" || current.pullRequestUrl !== bug.pullRequestUrl) return false;
    await finalizeResolved(tx, {
      agent,
      bug,
      claim,
      solverUserId,
      rewardedReviewerUserIds: reviewers,
      acceptedHeadSha,
      mergeCommitSha: null,
      record: { via: FORCE_MERGE_VIA, judgedAfterMerge: true, good: count.good, needed: count.needed },
      eventRecord: { via: FORCE_MERGE_VIA, judgedAfterMerge: true },
    });
    return true;
  });
  return moved ? "on_dev" : null;
}
