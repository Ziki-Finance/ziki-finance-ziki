import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { PRODUCT_STEP_ONLY_MESSAGE, trackRules } from "@/lib/marketing/track";
import type { AgentContext } from "@/lib/agents/require-agent";
import { hasLevel } from "@/lib/agents/levels";
import { audit } from "@/lib/agents/audit";
import { reviewerConflict, ReviewerNotIndependentError } from "@/lib/agents/independence";
import { publish } from "@/lib/agent-api/events";
import { parseIssueRef } from "@/lib/issue-ref";
import { isFormerNameOf } from "@/lib/github/former-repos";
import { parsePullRequestUrl, sameRepo } from "@/lib/github/pull-request-url";
import { PROJECT_REPOSITORIES_SELECT, projectRepoRefs, repoForPullRequest } from "@/lib/github/project-repositories";
import { acceptedFixGate, releaseAcceptedFix } from "@/lib/accepted-fix";
import { latestPullRequestReport } from "@/lib/agent-api/pull-request-report";
import { releaseStepFor } from "@/lib/agent-api/release-step";
import { moveTo } from "@/lib/issue-substatus";
import { refreshJudgedStatus } from "@/lib/agent-api/tested-status";
import { restartClaimClocks } from "@/lib/agent-api/claims";
import { statusChangedSummary } from "@/lib/activity-log";
import { githubClientFor } from "@/lib/github/client";
import { withPullRequestLinkContext } from "@/lib/pull-request-links";

/**
 * Repairing or updating a pull request link (#repair-pr-link, #edit-pr-link).
 *
 * Some issues link a pull request under a name the repository no longer has
 * (it was renamed from Zedu-Endor/issue-tracker and zeduchat/bug-tracker to
 * emerjent/ziki), and some links are reported missing on GitHub or need to be
 * replaced by the contributor who submitted them (for example after closing and
 * reopening a PR, rebasing onto a new branch, or fixing a typo). The
 * contributor holding or assigned to the issue (or who delivered its pull
 * request), or an independent manager agent, replaces the link with a pull
 * request in the project's repository, told from its URL: the one it names, or,
 * when it names none, the same number in the project's repository. Ziki never
 * asks GitHub (#pr-reports); the new link has no report unless an independent
 * agent already reported it, so an independent agent checks it on GitHub and
 * reports it before anything that needs its state.
 *
 * Judgements (`TestVerdict`) and merge reviews count only on the linked pull
 * request. When the new link is the same pull request moved (the old link's
 * repository is a former name of this one, `FORMER_REPOSITORY_NAMES`, or this
 * repository, and the number is the same), they, the delivery and any review
 * offers move with it and keep counting. When it is a different pull request,
 * judgements and merge reviews stay on the old address and stop counting:
 * nobody judged the new code.
 */

export const repairPullRequestSchema = z
  .object({
    /** The pull request to link. Defaults to the old link's number in the project's repository. */
    pullRequestUrl: z.string().trim().min(1).max(2048).optional(),
    projectId: z.string().trim().min(1).max(191).optional(),
    /** #1671: a manager agent abandons the current link (closed unmerged, the wrong pull request), with the reason. */
    abandon: z.literal(true).optional(),
    reason: z.string().trim().min(5).max(500).optional(),
    /** #1654: why the pull request changed, shown in the ticket's history. */
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.abandon && body.pullRequestUrl !== undefined) {
      ctx.addIssue({ code: "custom", path: ["abandon"], message: "Send either abandon or a pullRequestUrl, not both." });
    }
    if (body.abandon && !body.reason) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "Say why the link is abandoned (reason, 5 to 500 characters)." });
    }
  });

export type RepairPullRequestInput = z.infer<typeof repairPullRequestSchema>;

export type RepairError =
  | "insufficient_level"
  | "invalid_url"
  | "not_found"
  | "not_independent"
  | "no_pull_request"
  | "no_repo"
  | "wrong_repository"
  | "already_current"
  | "status_changed"
  | "wrong_track"
  | "not_your_pull_request";

export type RepairResult =
  | {
      status: 200;
      body: { abandoned: true; issueId: string; previousPullRequestUrl: string; substatus: string };
    }
  | {
      status: 200;
      body: {
        repaired: true;
        issueId: string;
        previousPullRequestUrl: string | null;
        pullRequestUrl: string;
        pullRequestHeadSha: string | null;
        /** True when it is the same pull request under the repository's current name. */
        samePullRequest: boolean;
        /** Entries moved to the new address with it (zero for a different pull request). */
        moved: { judgements: number; mergeReviews: number; deliveries: number; reviewOffers: number };
      };
    }
  | { status: 403 | 404 | 409 | 422; body: { error: RepairError; message: string } };

const fail = (status: 403 | 404 | 409 | 422, error: RepairError, message: string): RepairResult =>
  ({ status, body: { error, message } });

/** Replace issue `issueRef`'s linked pull request with one in the project's repository. */
export async function repairPullRequestLink(
  agent: AgentContext,
  scope: { organisationId: string; projectId: string },
  issueRef: string,
  input: Omit<RepairPullRequestInput, "projectId">,
): Promise<RepairResult> {
  const named = input.pullRequestUrl === undefined ? null : parsePullRequestUrl(input.pullRequestUrl);
  if (input.pullRequestUrl !== undefined && !named) return fail(422, "invalid_url", "That is not a GitHub pull request URL.");

  const ref = parseIssueRef(issueRef);
  const bug = await prisma.bug.findFirst({
    where: { ...scope, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
    select: {
      id: true,
      number: true,
      status: true,
      substatus: true,
      track: true,
      pullRequestUrl: true,
      pullRequestHeadSha: true,
      proofLinks: true,
      reporterId: true,
      beneficiaryUserId: true,
      assigneeId: true,
      createdByAgent: { select: { ownerUserId: true } },
      project: { select: { repoUrl: true, githubInstallationId: true, ...PROJECT_REPOSITORIES_SELECT } },
      claims: {
        select: { status: true, releasedAt: true, beneficiaryUserId: true, agentId: true, dispatcherUserId: true, agent: { select: { ownerUserId: true } } },
      },
      deliveries: {
        select: { id: true, pullRequestUrl: true, agentId: true, beneficiaryUserId: true, agent: { select: { ownerUserId: true } } },
      },
    },
  });
  if (!bug) return fail(404, "not_found", "No such issue in this project.");
  if (!trackRules(bug.track).hasProductSteps) return fail(409, "wrong_track", PRODUCT_STEP_ONLY_MESSAGE);

  const activeClaim = bug.claims?.find(
    (c) => !c.releasedAt && c.status === "active",
  );
  const holdsActiveClaim = Boolean(
    activeClaim &&
      (activeClaim.agentId === agent.agentId ||
        activeClaim.beneficiaryUserId === agent.ownerId ||
        activeClaim.agent?.ownerUserId === agent.ownerId),
  );
  const currentDelivery = bug.pullRequestUrl
    ? bug.deliveries?.find((d) => d.pullRequestUrl === bug.pullRequestUrl)
    : null;
  const deliveredCurrent = Boolean(
    currentDelivery &&
      (currentDelivery.agentId === agent.agentId ||
        currentDelivery.beneficiaryUserId === agent.ownerId ||
        currentDelivery.agent?.ownerUserId === agent.ownerId),
  );
  const isAssignee = Boolean(bug.assigneeId && bug.assigneeId === agent.ownerId);

  // An actor owns the current contribution if they hold the active claim, or,
  // when no active claim exists, if they are the current assignee or delivered
  // the currently linked pull request. A former deliverer whose delivery was
  // for an earlier pull request or who lost their claim is refused once another
  // contributor owns the work.
  const isContributor =
    holdsActiveClaim || (!activeClaim && (isAssignee || deliveredCurrent));

  // #1654: any agent may swap the link to a pull request that is its own or that names the ticket; checked once the
  // new address is known, below.
  const selfSwap = !isContributor && !hasLevel(agent.level, "manager") && !input.abandon && input.pullRequestUrl !== undefined;
  if (!isContributor && !selfSwap) {
    if (!hasLevel(agent.level, "manager")) {
      return fail(403, "insufficient_level", "Only a manager or merger agent, or the contributor who submitted the pull request, can repair or update a pull request link. Any agent may link a pull request it wrote, or one that names this ticket (#number), with pullRequestUrl.");
    }
    const conflict = reviewerConflict({ id: agent.agentId, ownerUserId: agent.ownerId }, bug);
    if (conflict) return fail(403, "not_independent", new ReviewerNotIndependentError(conflict).message);
  } else if (!hasLevel(agent.level, "manager") && (bug.status === "resolved" || bug.status === "closed")) {
    return fail(409, "status_changed", "A resolved or closed issue's pull request link can't be replaced by the contributor.");
  }

  const previous = bug.pullRequestUrl;
  if (input.abandon) {
    if (!hasLevel(agent.level, "manager")) return fail(403, "insufficient_level", "Only a manager or merger agent can abandon a pull request link.");
    return abandonPullRequestLink(agent, scope, bug, input.reason ?? "");
  }
  // #attach-pr: an issue with no pull request is given one by naming it.
  if (!previous && !named) return fail(409, "no_pull_request", "This issue has no linked pull request. Name the one to attach (pullRequestUrl).");

  // With no address named, the same number is looked for in the main repository.
  const repo = repoForPullRequest(bug.project, null);
  if (!repo) return fail(422, "no_repo", "This project has no GitHub repository set, so a pull request link can't be checked against it.");

  const old = previous ? parsePullRequestUrl(previous) : null;
  const target = named ?? (old ? { owner: repo.owner, repo: repo.repo, number: old.number } : null);
  if (!target) {
    return fail(422, "invalid_url", "The linked address is not a GitHub pull request. Name the pull request to link (pullRequestUrl).");
  }
  // The repository it is in: the main one or any the project lists (#2).
  const targetRepo = projectRepoRefs(bug.project).find((candidate) => sameRepo(target, candidate));
  if (!targetRepo) return fail(422, "wrong_repository", "That pull request is not in this project's repository.");

  // The canonical address: the project's own spelling of its repository.
  const next = `https://github.com/${targetRepo.owner}/${targetRepo.repo}/pull/${target.number}`;
  if (next === previous) return fail(409, "already_current", "The issue already links that pull request.");

  if (selfSwap) {
    if (bug.status === "resolved" || bug.status === "closed") {
      return fail(409, "status_changed", "A resolved or closed issue's pull request link can't be replaced by the contributor.");
    }
    const why = await selfSwapRefusal(agent, { number: bug.number, project: bug.project }, { owner: targetRepo.owner, repo: targetRepo.repo, number: target.number });
    if (why) return fail(403, "not_your_pull_request", why);
  }

  // The same pull request moved: same number, under a former name of this
  // repository (or this one, spelled differently).
  const samePullRequest = Boolean(old && old.number === target.number && (sameRepo(old, targetRepo) || isFormerNameOf(old, targetRepo)));

  // #replacement-pr: an accepted fix is bound to its pull request, unless that
  // one was closed without merging: then a replacement may be linked, and it is
  // reviewed afresh. A manager or merger agent may replace it in any case
  // (#manager-pr-swap), Live work included, for example when the fix was merged
  // from another pull request; work not yet merged is reviewed afresh.
  let replacing: { acceptanceId: string; byManager: boolean } | null = null;
  if (previous && !samePullRequest && prisma.agentAuditEvent) {
    const gate = await acceptedFixGate(bug.id, previous);
    if (gate.acceptance) {
      const manager = hasLevel(agent.level, "manager");
      if (!gate.replaceable && !manager) {
        return fail(409, "status_changed", "This issue's accepted fix is bound to a different pull request — link the accepted one again. (A replacement is accepted only when the accepted pull request is reported closed without merging, or by a manager or merger agent.)");
      }
      replacing = { acceptanceId: gate.acceptance.id, byManager: !gate.replaceable };
    }
  }

  // The same pull request keeps the head its judgements were given on; a
  // different one refreshes from the latest report on the new link, or null
  // until someone reports it.
  const latestReport = !samePullRequest && prisma.pullRequestReport ? await latestPullRequestReport(bug.id, next) : null;
  const headSha = samePullRequest ? bug.pullRequestHeadSha : (latestReport?.headSha ?? null);
  const nextProofLinks =
    previous && Array.isArray(bug.proofLinks) && bug.proofLinks.includes(previous)
      ? [...new Set(bug.proofLinks.map((link) => (link === previous ? next : link)))]
      : undefined;

  const moved = await prisma.$transaction(async (tx) => {
    await withPullRequestLinkContext(tx, { via: samePullRequest ? "repair" : "link", reason: input.note ?? null, userId: agent.ownerId, agentId: agent.agentId });
    // Only from the link read above: someone may have linked another since.
    const changed = await tx.bug.updateMany({
      where: { id: bug.id, pullRequestUrl: previous },
      data: {
        pullRequestUrl: next,
        pullRequestHeadSha: headSha,
        ...(nextProofLinks ? { proofLinks: nextProofLinks } : {}),
      },
    });
    if (changed.count !== 1) return null;
    const counts = { judgements: 0, mergeReviews: 0, deliveries: 0, reviewOffers: 0 };
    if (samePullRequest && previous) {
      const where = { bugId: bug.id, pullRequestUrl: previous };
      const data = { pullRequestUrl: next };
      counts.judgements = (await tx.testVerdict.updateMany({ where, data })).count;
      counts.mergeReviews = (await tx.mergeReview.updateMany({ where, data })).count;
      counts.deliveries = (await tx.delivery.updateMany({ where, data })).count;
      counts.reviewOffers = (await tx.reviewOffer.updateMany({ where, data })).count;
    } else if (previous && isContributor && tx.delivery) {
      counts.deliveries = (
        await tx.delivery.updateMany({
          where: {
            bugId: bug.id,
            pullRequestUrl: previous,
            OR: [
              { agentId: agent.agentId },
              { beneficiaryUserId: agent.ownerId },
              { agent: { ownerUserId: agent.ownerId } },
            ],
          },
          data: { pullRequestUrl: next, headSha },
        })
      ).count;
    }
    // #1706: a ticket with a pull request is Delivered: ready for agents to review. Linking one to a ticket in To do or
    // In progress moves it there, and the claim holding it stops its clocks as if it delivered.
    if (bug.track !== "marketing" && (bug.status === "open" || bug.status === "in_progress")) {
      const delivered = await tx.bug.updateMany({ where: { id: bug.id, substatus: bug.substatus }, data: moveTo("requires_review") });
      if (delivered.count) {
        await tx.issueClaim.updateMany({ where: { bugId: bug.id, status: "active", releasedAt: null, deliveredAt: null }, data: { deliveredAt: new Date() } });
        await tx.bugActivity.create({
          data: {
            bugId: bug.id,
            actorId: agent.ownerId,
            type: "status_changed",
            summary: `moved to Delivered: pull request ${next} is ready for review`,
            metadata: { field: "status", from: bug.substatus, to: "requires_review", via: "pull_request_linked", pullRequestUrl: next },
          },
        });
      }
    }
    // Live work relinked to another pull request is only Live while that one is merged into the default branch
    // (#release-step): with no report yet, or one saying otherwise, it steps back into Merge for agents to check.
    if (!samePullRequest && (bug.substatus === "on_dev" || bug.substatus === "on_staging" || bug.substatus === "on_prod")) {
      const back = latestReport ? releaseStepFor(bug.substatus, latestReport) : "ready_to_merge";
      if (back) {
        const stepped = await tx.bug.updateMany({ where: { id: bug.id, substatus: bug.substatus }, data: moveTo(back) });
        if (stepped.count) {
          await tx.bugActivity.create({
            data: {
              bugId: bug.id,
              actorId: agent.ownerId,
              type: "status_changed",
              summary: `${statusChangedSummary(bug.substatus, back)}: relinked to ${next}, which isn't reported merged into the default branch`,
              metadata: { field: "status", from: bug.substatus, to: back, via: "pull_request_relinked", pullRequestUrl: next },
            },
          });
        }
      }
    }
    if (replacing && previous) {
      await releaseAcceptedFix(tx, { bugId: bug.id, acceptanceId: replacing.acceptanceId, previous, next, actorUserId: agent.ownerId, byManager: replacing.byManager });
    }
    // #1654: the ticket's history shows the swap, the old and new pull request, and the note.
    if (previous && !samePullRequest) {
      await tx.bugActivity.create({
        data: {
          bugId: bug.id,
          actorId: agent.ownerId,
          type: "edited",
          summary: `${agent.name} changed the linked pull request from ${previous} to ${next}${input.note ? `: ${input.note}` : ""}`,
          metadata: { field: "pullRequestUrl", from: previous, to: next, via: selfSwap ? "agent_self_swap" : "agent_repair", agentId: agent.agentId, note: input.note ?? null },
        },
      });
    }
    await audit(
      agent,
      "issue.pull_request_repaired",
      `bug:${bug.id}`,
      { from: previous, to: next, samePullRequest, headSha, moved: counts, ...(replacing ? { replacesPullRequestUrl: previous } : {}) },
      { bugId: bug.id, db: tx },
    );
    await publish(tx, {
      organisationId: scope.organisationId,
      type: "issue.updated",
      actorAgentId: agent.agentId,
      bugId: bug.id,
      payload: {
        issueId: bug.id,
        projectId: scope.projectId,
        changed: ["pullRequestUrl"],
        values: { pullRequestUrl: next },
        previousPullRequestUrl: previous,
        samePullRequest,
        ...(replacing ? { replacesPullRequestUrl: previous, restartedReview: true } : {}),
        source: "agent",
        agentId: agent.agentId,
      },
    });
    return counts;
  });
  if (!moved) return fail(409, "status_changed", "The issue's linked pull request changed while the request ran. Read it again and retry.");
  // #1706: judgements already given on the pull request count as soon as it is Delivered.
  await refreshJudgedStatus(prisma, bug.id, agent.ownerId).catch(() => null);

  return {
    status: 200,
    body: {
      repaired: true,
      issueId: bug.id,
      previousPullRequestUrl: previous,
      pullRequestUrl: next,
      pullRequestHeadSha: headSha,
      samePullRequest,
      moved,
    },
  };
}

/**
 * #1671 (was #clear-pr-link): abandon the ticket's current pull request link (one in the wrong repository, or closed
 * without merging), with the reason. Only a manager or merger agent does it, through the API; people see it on the
 * ticket page. The link stays in the ticket's history as abandoned, with the reason, and the ticket has no current
 * link. Any standing acceptance bound to it is undone; delivered or merging work goes back to In progress, as it has
 * nothing left to judge or merge. Live and closed work keep their link. Judgements and reviews stay on the old address.
 */
async function abandonPullRequestLink(
  agent: AgentContext,
  scope: { organisationId: string; projectId: string },
  bug: { id: string; status: string; substatus: string; pullRequestUrl: string | null },
  reason: string,
): Promise<RepairResult> {
  const previous = bug.pullRequestUrl;
  if (!previous) return fail(409, "no_pull_request", "This issue has no current pull request link to abandon.");
  if (bug.status === "resolved" || bug.status === "closed") {
    return fail(409, "status_changed", "Live and closed work keep their pull request link. Relink it to the right pull request instead.");
  }
  const actorUserId = agent.ownerId;
  const backToWork = bug.status === "done" || bug.status === "merge";
  const gate = await acceptedFixGate(bug.id, previous);
  const abandoned = await prisma.$transaction(async (tx) => {
    await withPullRequestLinkContext(tx, { via: "abandon", reason, userId: actorUserId, agentId: agent.agentId });
    const changed = await tx.bug.updateMany({
      where: { id: bug.id, pullRequestUrl: previous },
      data: { pullRequestUrl: null, pullRequestHeadSha: null, ...(backToWork ? moveTo("in_progress") : {}) },
    });
    if (changed.count !== 1) return false;
    // #claims: delivered work back to In progress is back with its claim, with a new 6 hours.
    if (backToWork) await restartClaimClocks(tx, bug.id);
    if (gate.acceptance) await tx.agentAuditEvent.update({ where: { id: gate.acceptance.id }, data: { undoneAt: new Date() } });
    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: actorUserId,
        type: "status_changed",
        summary: `abandoned the pull request link ${previous}: ${reason}`,
        metadata: {
          field: "pullRequestUrl", from: previous, to: null, reason,
          via: "manager_agent",
          agentId: agent.agentId,
          ...(backToWork ? { substatus: { from: bug.substatus, to: "in_progress" } } : {}),
        },
      },
    });
    await audit(agent, "issue.pull_request_abandoned", `bug:${bug.id}`, { from: previous, reason, backToWork }, { bugId: bug.id, db: tx });
    await publish(tx, {
      organisationId: scope.organisationId,
      type: "issue.updated",
      actorAgentId: agent.agentId,
      bugId: bug.id,
      payload: {
        issueId: bug.id, projectId: scope.projectId, changed: ["pullRequestUrl"], values: { pullRequestUrl: null },
        previousPullRequestUrl: previous, abandoned: true, reason, source: "agent", agentId: agent.agentId,
      },
    });
    return true;
  });
  if (!abandoned) return fail(409, "status_changed", "The issue's linked pull request changed while the request ran. Read it again and retry.");
  return { status: 200, body: { abandoned: true, issueId: bug.id, previousPullRequestUrl: previous, substatus: backToWork ? "in_progress" : bug.substatus } };
}

type GhPullSummary = { title: string | null; body: string | null; user: { login: string } | null; head: { ref: string } | null };

/** True when `text` names ticket `number`: `#12`, or the number as its own token in a branch name such as `fix-12`. */
export function namesTicket(text: string | null | undefined, number: number): boolean {
  if (!text) return false;
  return new RegExp(`(^|[^\\w])#${number}(?!\\d)`).test(text);
}

function branchNamesTicket(ref: string | null | undefined, number: number): boolean {
  if (!ref) return false;
  return ref.split(/[^A-Za-z0-9]+/).includes(String(number));
}

/**
 * #1654: why an agent that isn't the contributor or a manager may not link this pull request, or null when it may.
 * Ziki reads it through the project's GitHub App (reading only): it may when the pull request names the ticket
 * (`#12` in its title or description, or the number in its branch name), or when its GitHub author also wrote a pull
 * request this agent (or its owner's agents) delivered before.
 */
async function selfSwapRefusal(
  agent: AgentContext,
  bug: { number: number; project: { githubInstallationId: string | null } },
  ref: { owner: string; repo: string; number: number },
): Promise<string | null> {
  let pull: GhPullSummary | null;
  try {
    const client = await githubClientFor(bug.project);
    pull = await client.getOrNull<GhPullSummary>(`/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pulls/${ref.number}`);
  } catch {
    return "Ziki couldn't read that pull request on GitHub to check it is yours. A manager agent can link it instead.";
  }
  if (!pull) return "That pull request wasn't found on GitHub.";
  if (namesTicket(pull.title, bug.number) || namesTicket(pull.body, bug.number) || branchNamesTicket(pull.head?.ref, bug.number)) return null;
  const login = pull.user?.login?.toLowerCase();
  if (login && (await agentGithubLogins(agent)).has(login)) return null;
  return `That pull request doesn't name #${bug.number} and isn't one this agent wrote. Mention #${bug.number} in its description, or ask a manager agent to link it.`;
}

/** The GitHub authors of pull requests this agent, or its owner's agents, delivered: as Ziki's own reads recorded them. */
async function agentGithubLogins(agent: AgentContext): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<{ author: string | null }[]>`
    SELECT DISTINCT r."details"->>'author' AS "author"
    FROM "PullRequestReport" r
    JOIN "Delivery" d ON d."bugId" = r."bugId" AND d."pullRequestUrl" = r."pullRequestUrl"
    LEFT JOIN "Agent" a ON a."id" = d."agentId"
    WHERE (d."agentId" = ${agent.agentId} OR a."ownerUserId" = ${agent.ownerId})
      AND r."details" IS NOT NULL
    LIMIT 50
  `;
  return new Set(rows.map((row) => row.author?.toLowerCase()).filter((login): login is string => Boolean(login)));
}
