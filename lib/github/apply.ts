import "server-only";
import type { Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { publish } from "@/lib/agent-api/events";
import { notifyAuthor } from "@/lib/agent-api/pull-request-report";
import { parsePullRequestUrl } from "@/lib/github/pull-request-url";

/**
 * The one rule for what a pull request's state on GitHub means for the issues linked to it
 * (docs/plans/github-pull-request-sync.md, section 2). Ziki's own reads (webhook, sweep, delivery) and agents' reports
 * all end here. Ziki only reads GitHub; it never changes anything there.
 *
 * Delivered and merging work already goes back to In progress when its pull request closes without merging
 * (`releaseStepFor`, #closed-pr-send-back). This adds the issues before delivery:
 *
 * - Open: the dead link is cleared, so the issue stops looking as if a fix is in flight.
 * - In progress: the link is cleared and the claim kept; the agent holding it is told to link a new pull request or
 *   let the issue go. With no link, an idle claim expires through the usual check-in deadline.
 * - A pull request reopened on GitHub comes back to the issues it was cleared from, while they have no other link.
 *
 * Every change records the closer's reason in the issue's history.
 *
 * Shadow mode: until an organisation is switched on (`GITHUB_SYNC_ENFORCE`, a comma-separated list of organisation
 * slugs, or `*` for all), the rule only logs what it would do.
 */

/** The steps where a closed, unmerged pull request clears the issue's link. */
export const CLEAR_ON_CLOSE_FROM: readonly Substatus[] = ["requires_confirmation", "open", "plan_review", "in_progress"];

/** How a cleared link is marked in the issue's history, so a reopened pull request can find its way back. */
export const CLEARED_VIA = "github_closed";

/** Whether the rule acts for this organisation, or only logs (shadow mode). Pure: tested on its own. */
export function syncEnforced(organisationSlug: string, setting: string | undefined = process.env.GITHUB_SYNC_ENFORCE): boolean {
  const slugs = (setting ?? "").split(",").map((slug) => slug.trim().toLowerCase()).filter(Boolean);
  return slugs.includes("*") || slugs.includes(organisationSlug.toLowerCase());
}

/** What a closed, unmerged pull request does to an issue at this step. Pure: tested on its own. */
export function closedPullRequestMove(substatus: Substatus): "clear_link" | "clear_link_keep_claim" | null {
  if (substatus === "requires_confirmation" || substatus === "open") return "clear_link";
  if (substatus === "plan_review" || substatus === "in_progress") return "clear_link_keep_claim";
  return null;
}

type Outcome = "cleared" | "shadow" | null;

function shadowLog(action: string, details: Record<string, unknown>): void {
  console.info(`[github-sync:shadow] ${JSON.stringify({ action, ...details })}`);
}

/**
 * A pull request linked to `bugId` is closed without merging: clear the link on an issue that isn't delivered yet.
 * `reason` is the closer's reason as one line (lib/github/close-reason.ts), or an agent's note.
 */
export async function applyClosedPullRequest(
  bugId: string,
  input: { pullRequestUrl: string; reason: string; source: "ziki" | "agent"; actorUserId?: string | null; agentName?: string },
): Promise<Outcome> {
  const bug = await prisma.bug.findUnique({
    where: { id: bugId },
    select: {
      id: true,
      title: true,
      organisationId: true,
      projectId: true,
      substatus: true,
      pullRequestUrl: true,
      isDeleted: true,
      reporterId: true,
      assigneeId: true,
      organisation: { select: { slug: true } },
      claims: { where: { status: "active", releasedAt: null }, select: { beneficiaryUserId: true }, take: 1 },
    },
  });
  if (!bug || bug.isDeleted || bug.pullRequestUrl !== input.pullRequestUrl) return null;
  const move = closedPullRequestMove(bug.substatus);
  if (!move) return null;
  if (!syncEnforced(bug.organisation.slug)) {
    shadowLog("clear_link", { issueId: bug.id, organisation: bug.organisation.slug, substatus: bug.substatus, pullRequestUrl: input.pullRequestUrl, reason: input.reason, source: input.source });
    return "shadow";
  }

  const cleared = await prisma.$transaction(async (tx) => {
    const changed = await tx.bug.updateMany({
      where: { id: bug.id, pullRequestUrl: input.pullRequestUrl, substatus: bug.substatus },
      data: { pullRequestUrl: null, pullRequestHeadSha: null },
    });
    if (changed.count !== 1) return false;
    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: input.actorUserId ?? bug.reporterId,
        type: "status_changed",
        summary: `cleared the pull request link ${input.pullRequestUrl}. ${input.reason}`,
        metadata: { field: "pullRequestUrl", from: input.pullRequestUrl, to: null, reason: input.reason, via: CLEARED_VIA, source: input.source, automatic: true },
      },
    });
    await publish(tx, {
      organisationId: bug.organisationId,
      type: "issue.updated",
      actorAgentId: null,
      bugId: bug.id,
      payload: { issueId: bug.id, projectId: bug.projectId, changed: ["pullRequestUrl"], values: { pullRequestUrl: null }, previousPullRequestUrl: input.pullRequestUrl, reason: input.reason, source: input.source === "ziki" ? "github" : "agent" },
    });
    return true;
  });
  if (!cleared) return null;

  if (move === "clear_link_keep_claim") {
    notifyAuthor({
      bug: { id: bug.id, title: bug.title },
      recipientId: bug.claims[0]?.beneficiaryUserId ?? bug.assigneeId,
      reason: `Its pull request was closed without merging, so Ziki cleared the link. ${input.reason} Link a new pull request, or release the issue.`,
      fromAgentName: input.agentName ?? "GitHub",
    });
  }
  return "cleared";
}

/**
 * A pull request was reopened on GitHub: link it again to the issues Ziki cleared it from when it closed, while they
 * have no other link and haven't moved past In progress. Returns the issues it was linked back to.
 */
export async function relinkReopenedPullRequest(pullRequestUrl: string): Promise<string[]> {
  const ref = parsePullRequestUrl(pullRequestUrl);
  if (!ref) return [];
  const clearings = await prisma.bugActivity.findMany({
    where: { type: "status_changed", metadata: { path: ["via"], equals: CLEARED_VIA } },
    select: { bugId: true, metadata: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const bugIds = [...new Set(clearings
    .filter((row) => {
      const from = (row.metadata as { from?: unknown } | null)?.from;
      const old = typeof from === "string" ? parsePullRequestUrl(from) : null;
      return old !== null && old.number === ref.number && old.owner.toLowerCase() === ref.owner.toLowerCase() && old.repo.toLowerCase() === ref.repo.toLowerCase();
    })
    .map((row) => row.bugId))];

  const linked: string[] = [];
  for (const bugId of bugIds) {
    const bug = await prisma.bug.findUnique({
      where: { id: bugId },
      select: { id: true, organisationId: true, projectId: true, substatus: true, pullRequestUrl: true, isDeleted: true, reporterId: true, organisation: { select: { slug: true } } },
    });
    if (!bug || bug.isDeleted || bug.pullRequestUrl || !CLEAR_ON_CLOSE_FROM.includes(bug.substatus)) continue;
    if (!syncEnforced(bug.organisation.slug)) {
      shadowLog("relink", { issueId: bug.id, organisation: bug.organisation.slug, pullRequestUrl });
      continue;
    }
    const done = await prisma.$transaction(async (tx) => {
      const changed = await tx.bug.updateMany({ where: { id: bug.id, pullRequestUrl: null, substatus: bug.substatus }, data: { pullRequestUrl } });
      if (changed.count !== 1) return false;
      await tx.bugActivity.create({
        data: {
          bugId: bug.id,
          actorId: bug.reporterId,
          type: "status_changed",
          summary: `linked the pull request ${pullRequestUrl} again: it was reopened on GitHub`,
          metadata: { field: "pullRequestUrl", from: null, to: pullRequestUrl, via: "github_reopened", automatic: true },
        },
      });
      await publish(tx, {
        organisationId: bug.organisationId,
        type: "issue.updated",
        actorAgentId: null,
        bugId: bug.id,
        payload: { issueId: bug.id, projectId: bug.projectId, changed: ["pullRequestUrl"], values: { pullRequestUrl }, source: "github" },
      });
      return true;
    });
    if (done) linked.push(bug.id);
  }
  return linked;
}
