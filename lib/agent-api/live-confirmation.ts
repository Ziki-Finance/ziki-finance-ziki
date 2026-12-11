import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { parseIssueRef } from "@/lib/issue-ref";
import { moveTo, STATUS_OF } from "@/lib/issue-substatus";
import { statusChangedSummary } from "@/lib/activity-log";
import { publish } from "@/lib/agent-api/events";
import { creditAcceptedWork } from "@/lib/agent-api/claims";
import { latestPullRequestReport } from "@/lib/agent-api/pull-request-report";
import { reopenOriginalAfterRevert } from "@/lib/take-it-back-server";

/**
 * Confirm: the one gate after delivery (#one-gate). An agent delivers a ticket and it waits, unmerged, in Delivered;
 * a Confirm moves it straight to Live · Confirmed. Nothing else moves delivered work forward, and nothing blocks
 * Confirm: not merge reviews, deploy reports or what GitHub says. GitHub's state is a side status, kept
 * and shown on its own (pull request reports); a person who confirms while GitHub disagrees sees a short warning first
 * (`githubMismatch`), never a refusal.
 *
 * A person confirms from the Work Feed or the ticket page; any agent confirms with
 * `POST /api/v1/issues/{id}/live-confirmation` (or `/resolve`), for its owner.
 */

const NOT_FOUND = "Issue not found.";
const NOT_DELIVERED = "Only delivered work can be confirmed: it isn't delivered yet, or it is closed.";

/** Where Confirm may start: delivered work, and the old steps between delivery and Live. */
const CONFIRMABLE = new Set(["requires_review", "accepted", "ready_to_merge", "error", "awaiting_release", "force_merged"]);

export type LiveConfirmation = { issueId: string; liveConfirmedAt: string; alreadyConfirmed: boolean; status: string; substatus: string };

type ConfirmBug = {
  id: string;
  organisationId: string;
  projectId: string;
  track: string | null;
  status: string;
  substatus: string;
  pullRequestUrl: string | null;
  liveConfirmedAt: Date | null;
};

const CONFIRM_SELECT = {
  id: true,
  organisationId: true,
  projectId: true,
  track: true,
  status: true,
  substatus: true,
  pullRequestUrl: true,
  liveConfirmedAt: true,
} satisfies Prisma.BugSelect;

/** Live for this ticket: marketing work is Published, product work is On prod. */
function liveStep(track: string | null) {
  return track === "marketing" ? ("published" as const) : ("on_prod" as const);
}

/**
 * What GitHub says that doesn't match a Confirm, as one short sentence for the warning, or null when it matches (or
 * there is no pull request to compare). Never a blocker.
 */
export async function githubMismatch(bug: { id: string; pullRequestUrl: string | null }): Promise<string | null> {
  if (!bug.pullRequestUrl) return null;
  const report = await latestPullRequestReport(bug.id, bug.pullRequestUrl);
  if (!report) return "GitHub hasn't been checked for this pull request yet, so Ziki can't tell whether it is merged.";
  if (report.state === "closed") return "GitHub says this pull request was closed without merging.";
  if (report.state !== "merged") {
    const extra = report.checks === "failing" ? " and its checks are failing" : report.mergeable === false ? " and it has a conflict" : "";
    return `GitHub says this pull request is still open, not merged${extra}.`;
  }
  if (report.inDefaultBranch === false) return `GitHub says this pull request was merged into ${report.mergedInto ?? "another branch"}, not the main branch.`;
  return null;
}

/**
 * Confirms the ticket for `userId` (the person, or the agent's owner): delivered work moves to Live · Confirmed, with
 * its claim credited and released; live work that wasn't confirmed yet is only marked confirmed. Throws
 * `IssueApiError` 409 `not_delivered` for work that isn't delivered (Feedback, Open, In progress, Broken, Closed).
 */
export async function confirmWork(
  userId: string,
  bug: ConfirmBug,
  by: { agentId?: string | null; via: "person" | "agent" },
): Promise<LiveConfirmation> {
  // A force-merged ticket is merged but not yet confirmed: like delivered work, its Confirm takes it Live (#one-gate).
  const live = bug.status === "resolved" && bug.substatus !== "merged_broken" && bug.substatus !== "force_merged";
  if (!live && !CONFIRMABLE.has(bug.substatus)) {
    throw new IssueApiError(409, NOT_DELIVERED, { error: "not_delivered", message: NOT_DELIVERED, status: bug.status, substatus: bug.substatus });
  }
  if (live && bug.liveConfirmedAt) {
    return { issueId: bug.id, liveConfirmedAt: bug.liveConfirmedAt.toISOString(), alreadyConfirmed: true, status: bug.status, substatus: bug.substatus };
  }
  const at = new Date();
  const to = live ? null : liveStep(bug.track);
  const confirmed = await prisma.$transaction(async (tx) => {
    // Only the first Confirm counts: a second one at the same moment finds the ticket already confirmed.
    const { count } = await tx.bug.updateMany({
      where: { id: bug.id, liveConfirmedAt: null, substatus: bug.substatus as never },
      data: { liveConfirmedAt: at, liveConfirmedById: userId, ...(to ? moveTo(to) : {}) },
    });
    if (count === 0) return false;
    if (to) {
      // #785: an agent's Confirm names the agent, so a manager can correct who confirmed it or undo it.
      const agent = by.agentId ? await tx.agent.findUnique({ where: { id: by.agentId }, select: { name: true } }) : null;
      await tx.bugActivity.create({
        data: {
          bugId: bug.id,
          actorId: userId,
          type: "status_changed",
          summary: `Confirmed: ${statusChangedSummary(bug.substatus as never, to)}`,
          metadata: { field: "status", from: bug.substatus, to, confirmed: true, via: by.via, pullRequestUrl: bug.pullRequestUrl, ...(by.agentId ? { agentId: by.agentId, agentName: agent?.name ?? null } : {}) },
        },
      });
      // #claims: the agent whose delivery is confirmed gets the credit; every other claim is let go.
      await creditAcceptedWork(tx, bug, "resolved");
      await publish(tx, {
        organisationId: bug.organisationId,
        type: "issue.accepted",
        payload: { issueId: bug.id, pullRequestUrl: bug.pullRequestUrl, ...moveTo(to), confirmed: true, via: by.via, confirmedByUserId: userId },
        actorAgentId: by.agentId ?? undefined,
        bugId: bug.id,
        projectId: bug.projectId,
      });
      // #851: a confirmed revert returns the original issue to Open.
      await reopenOriginalAfterRevert(tx, bug.id);
    }
    return true;
  });
  if (!confirmed) {
    const fresh = await prisma.bug.findUniqueOrThrow({ where: { id: bug.id }, select: { liveConfirmedAt: true, status: true, substatus: true } });
    if (!fresh.liveConfirmedAt) {
      throw new IssueApiError(409, NOT_DELIVERED, { error: "not_delivered", message: NOT_DELIVERED, status: fresh.status, substatus: fresh.substatus });
    }
    return { issueId: bug.id, liveConfirmedAt: fresh.liveConfirmedAt.toISOString(), alreadyConfirmed: true, status: fresh.status, substatus: fresh.substatus };
  }
  return { issueId: bug.id, liveConfirmedAt: at.toISOString(), alreadyConfirmed: false, status: to ? STATUS_OF[to] : bug.status, substatus: to ?? bug.substatus };
}

/** The ticket Confirm acts on, by number or id, in the project. */
export async function confirmableBug(scope: { organisationId: string; projectId?: string }, issueRef: string): Promise<ConfirmBug | null> {
  const parsed = parseIssueRef(issueRef);
  return prisma.bug.findFirst({
    where: { organisationId: scope.organisationId, ...(scope.projectId ? { projectId: scope.projectId } : {}), isDeleted: false, ...(parsed.kind === "number" ? { number: parsed.number } : { id: parsed.id }) },
    select: CONFIRM_SELECT,
  });
}

/**
 * `POST /api/v1/issues/{id}/live-confirmation`: any agent confirms delivered work for its owner, as the Confirm button
 * does. No level is needed and nothing is checked on GitHub. 200 `{ issueId, liveConfirmedAt, alreadyConfirmed, status,
 * substatus }`.
 */
export async function agentConfirmLiveWork(
  agent: { agentId: string; ownerId: string; organisationId: string },
  scope: { organisationId: string; projectId: string },
  issueRef: string,
): Promise<LiveConfirmation> {
  const bug = await confirmableBug(scope, issueRef);
  if (!bug) throw new IssueApiError(404, NOT_FOUND, { error: "not_found", message: NOT_FOUND });
  const result = await confirmWork(agent.ownerId, bug, { agentId: agent.agentId, via: "agent" });
  if (!result.alreadyConfirmed) {
    await audit({ agentId: agent.agentId, organisationId: bug.organisationId }, "issue.live_confirmed", `bug:${bug.id}`, { issueId: bug.id }, { bugId: bug.id });
  }
  return result;
}
