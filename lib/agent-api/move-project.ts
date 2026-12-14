import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { publishWebEvent } from "@/lib/agent-api/web-events";
import { activityCreateData } from "@/lib/activity-log";
import { parseIssueRef } from "@/lib/issue-ref";
import { PROJECT_REPOSITORIES_SELECT, projectRepoRefs } from "@/lib/github/project-repositories";
import { parsePullRequestUrl, sameRepo } from "@/lib/github/pull-request-url";
import { activeIn } from "@/lib/agents/active-in";
import { releaseHeldClaim } from "@/lib/agent-api/claims";
import { holdStorage } from "@/lib/call-files";
import { ensureDefaultIssueTypes, FALLBACK_TYPE_NAME } from "@/lib/issue-types";
import type { AgentLevel, Prisma } from "@prisma/client";

/**
 * Moving a ticket to another project (#move-project, #1678), for one filed in the wrong place. Agents use
 * `POST /api/v1/issues/{id}/project`, within their organisation; people use the Move to project item in the ticket's
 * ⋯ menu, to any project of the organisations they belong to. Both go through `moveIssueToProject`.
 *
 * Inside its organisation its number stays (numbers are organisation-wide, and the old address redirects to the new
 * one). In another organisation it takes that one's next number, and the old number leads to it; what can't go with
 * it is said at `crossOrganisations`. Its comments, deliveries, pull request and history always move with it. A pull request that isn't in one of the new project's
 * repositories is reported in `pullRequest.inProjectRepository: false`, so it can be relinked
 * (POST /api/v1/issues/{id}/pull-request, or Edit pull request on the page). The history records the move and the
 * reason, and `issue.updated` is published with `changedFields: ["projectId"]`.
 */

export const moveProjectSchema = z.object({
  toProjectId: z.string().trim().min(1).max(191),
  reason: z.string().trim().min(1).max(2000),
});

/** The reason is optional on the page (#1678); agents always give one. */
export const MOVE_REASON_MAX = 2000;

export type MovedIssue = {
  issueId: string;
  number: number;
  fromProjectId: string;
  projectId: string;
  /** The ticket's linked pull request, and whether it is in one of the new project's repositories. */
  pullRequest: { url: string; inProjectRepository: boolean } | null;
};

/** Who moves it: an agent (its owner is the actor in the history) or a person in the web app. */
export type MoveActor =
  | { kind: "agent"; agentId: string; ownerId: string }
  | { kind: "person"; userId: string };

function refuse(status: number, error: string, message: string): never {
  throw new IssueApiError(status, message, { error, message });
}

type MovingTicket = { id: string; organisationId: string; number: number; type: { name: string; security: boolean; track: string } | null };

/** The other organisation's type for the ticket: the same name, else its security type or its general one. */
async function typeIn(tx: Prisma.TransactionClient, organisationId: string, type: MovingTicket["type"]): Promise<string | null> {
  if (!type) return null;
  const types = await tx.issueType.findMany({
    where: { organisationId, ...(type.security ? { security: true } : { security: false, track: type.track as never }) },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  const named = (name: string) => types.find((item) => item.name.toLowerCase() === name.toLowerCase());
  return (named(type.name) ?? (type.security ? types[0] : named(FALLBACK_TYPE_NAME)))?.id ?? null;
}

/**
 * The ticket leaves its organisation for another, inside the move's transaction; answers the fields it takes on.
 * - It takes the other organisation's next number, or the one it had there before. Its old number leads to it.
 * - Claims of agents that don't work in the other organisation are released there, and work nobody holds any more is
 *   Open again. An assignee who isn't a member there is taken off.
 * - Its type becomes the one of the same name; its marketing asset stays behind.
 * - Links to tickets that stay (parent, sub-tickets, blockers, duplicates, the linked product issue) are cut.
 * - Its files count towards the other organisation's storage, and are refused when they don't fit.
 * Points and earnings already written stay with the organisation that paid them.
 */
async function crossOrganisations(
  tx: Prisma.TransactionClient,
  bug: MovingTicket,
  to: { organisationId: string; projectId: string },
  actorUserId: string,
): Promise<Prisma.BugUncheckedUpdateManyInput & { number: number }> {
  const files: Prisma.AttachmentWhereInput = {
    OR: [{ bugId: bug.id }, { comment: { bugId: bug.id } }, { securityFinding: { bugId: bug.id } }],
  };
  const { _sum } = await tx.attachment.aggregate({ where: files, _sum: { size: true } });
  await holdStorage(tx, to.organisationId, _sum.size ?? 0);
  await tx.attachment.updateMany({ where: files, data: { organisationId: to.organisationId } });

  await tx.$queryRaw`SELECT "id" FROM "Bug" WHERE "id" = ${bug.id} FOR NO KEY UPDATE`;
  const leaving = await tx.issueClaim.findMany({
    where: { bugId: bug.id, releasedAt: null, NOT: { agent: activeIn(to.organisationId) } },
    select: { id: true, bugId: true, agentId: true, beneficiaryUserId: true },
  });
  for (const claim of leaving) {
    await releaseHeldClaim(tx, claim, "moved_to_another_organisation", { organisationId: bug.organisationId, actorUserId });
  }
  const { assigneeId } = await tx.bug.findUniqueOrThrow({ where: { id: bug.id }, select: { assigneeId: true } });
  const assigneeStays = assigneeId
    ? await tx.membership.findUnique({ where: { organisationId_userId: { organisationId: to.organisationId, userId: assigneeId } }, select: { id: true } })
    : null;

  await tx.issueBlocker.deleteMany({ where: { OR: [{ blockedBugId: bug.id }, { blockerBugId: bug.id }] } });
  await tx.bug.updateMany({ where: { parentId: bug.id }, data: { parentId: null } });
  await tx.bug.updateMany({ where: { linkedIssueId: bug.id }, data: { linkedIssueId: null } });
  await tx.bug.updateMany({ where: { duplicateOfId: bug.id }, data: { duplicateOfId: null } });
  await tx.bug.updateMany({ where: { doneByIssueId: bug.id }, data: { doneByIssueId: null } });
  await tx.securityFinding.updateMany({ where: { bugId: bug.id }, data: to });

  // Back where it once was: it has a number there already.
  const before = await tx.issueNumberAlias.findFirst({
    where: { organisationId: to.organisationId, bugId: bug.id },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  let number: number;
  if (before) {
    number = before.number;
    await tx.issueNumberAlias.delete({ where: { organisationId_number: { organisationId: to.organisationId, number } } });
  } else {
    const { nextNumber } = await tx.organisation.update({
      where: { id: to.organisationId },
      data: { nextNumber: { increment: 1 } },
      select: { nextNumber: true },
    });
    number = nextNumber - 1;
  }
  await tx.issueNumberAlias.create({ data: { organisationId: bug.organisationId, number: bug.number, bugId: bug.id } });

  return {
    organisationId: to.organisationId,
    number,
    typeId: await typeIn(tx, to.organisationId, bug.type),
    assetId: null,
    parentId: null,
    linkedIssueId: null,
    duplicateOfId: null,
    doneByIssueId: null,
    ...(assigneeId && !assigneeStays ? { assigneeId: null } : {}),
  };
}

/**
 * Move the ticket `bugId` of `organisationId` to `toProjectId`, a project of one of `toOrganisationIds` (the caller
 * has checked the mover may put tickets there). Throws `IssueApiError` for a refusal.
 */
export async function moveIssueToProject(input: {
  organisationId: string;
  toOrganisationIds: readonly string[];
  bugId: string;
  toProjectId: string;
  reason: string | null;
  actor: MoveActor;
}): Promise<MovedIssue> {
  const { organisationId, actor } = input;
  const reason = input.reason?.trim() ? input.reason.trim().slice(0, MOVE_REASON_MAX) : null;
  const bug = await prisma.bug.findFirst({
    where: { id: input.bugId, organisationId, isDeleted: false },
    select: {
      id: true, organisationId: true, number: true, projectId: true, pullRequestUrl: true,
      type: { select: { name: true, security: true, track: true } },
      project: { select: { name: true } },
      organisation: { select: { name: true } },
    },
  });
  if (!bug) refuse(404, "not_found", "Issue not found.");
  const target = await prisma.project.findFirst({
    where: { id: input.toProjectId, organisationId: { in: [...input.toOrganisationIds] }, archivedAt: null, organisation: { archivedAt: null } },
    select: { id: true, name: true, repoUrl: true, organisationId: true, organisation: { select: { name: true } }, ...PROJECT_REPOSITORIES_SELECT },
  });
  if (!target) refuse(404, "project_not_found", "No project with that id here.");
  if (target.id === bug.projectId) refuse(409, "same_project", `The issue is already in ${target.name}.`);

  const actorUserId = actor.kind === "agent" ? actor.ownerId : actor.userId;
  const crosses = target.organisationId !== organisationId;
  const from = crosses ? `${bug.organisation.name} / ${bug.project.name}` : bug.project.name;
  const to = crosses ? `${target.organisation.name} / ${target.name}` : target.name;
  if (crosses) await ensureDefaultIssueTypes(target.organisationId);
  const number = await prisma.$transaction(async (tx) => {
    const crossing = crosses ? await crossOrganisations(tx, bug, { organisationId: target.organisationId, projectId: target.id }, actorUserId) : null;
    // The organisation it leaves hears of it while the ticket is still there.
    if (crosses && actor.kind === "person") {
      await publishWebEvent(tx, {
        bugId: bug.id, type: "issue.updated", actorUserId: actor.userId,
        payload: { issueId: bug.id, projectId: bug.projectId, changedFields: ["organisationId"], ...(reason ? { reason } : {}) },
      });
    }
    const { count } = await tx.bug.updateMany({ where: { id: bug.id, projectId: bug.projectId }, data: { ...crossing, projectId: target.id } });
    if (count === 0) refuse(409, "status_changed", "The issue changed meanwhile; read it again.");
    await tx.bugActivity.createMany({
      data: activityCreateData([
        {
          bugId: bug.id,
          actorId: actorUserId,
          type: "edited",
          summary: `moved this issue from ${from} to ${to}${crossing ? `: #${bug.number} is now #${crossing.number}` : ""}`,
          metadata: { field: "project", from, to, ...(reason ? { note: reason } : {}) },
        },
      ]),
    });
    const payload = { issueId: bug.id, projectId: target.id, fromProjectId: bug.projectId, changedFields: crossing ? ["organisationId", "projectId", "number"] : ["projectId"], ...(reason ? { reason } : {}) };
    if (actor.kind === "agent") {
      await publish(tx, { organisationId, type: "issue.updated", bugId: bug.id, actorAgentId: actor.agentId, payload });
    } else {
      await publishWebEvent(tx, { bugId: bug.id, type: "issue.updated", actorUserId: actor.userId, payload });
    }
    return crossing?.number ?? bug.number;
  }, { timeout: 20_000 });
  // The agent audit log is for agents' actions; a person's move is on record in the history and the event.
  if (actor.kind === "agent") {
    await audit(
      { agentId: actor.agentId, organisationId },
      "issue.project_moved",
      `bug:${bug.id}`,
      { issueId: bug.id, from: bug.projectId, to: target.id, reason },
      { bugId: bug.id },
    );
  }

  const linked = parsePullRequestUrl(bug.pullRequestUrl);
  const pullRequest = bug.pullRequestUrl
    ? { url: bug.pullRequestUrl, inProjectRepository: !!linked && projectRepoRefs(target).some((repo) => sameRepo(repo, linked)) }
    : null;
  return { issueId: bug.id, number, fromProjectId: bug.projectId, projectId: target.id, pullRequest };
}

export async function agentMoveIssueToProject(
  agent: { agentId: string; ownerId: string; organisationId: string; level: AgentLevel },
  scope: { organisationId: string; projectId: string },
  issueRef: string,
  raw: unknown,
): Promise<MovedIssue> {
  const body = moveProjectSchema.safeParse(raw);
  if (!body.success) refuse(400, "invalid_body", "Give toProjectId (the project to move it to) and a reason.");
  const parsed = parseIssueRef(issueRef);
  const bug = await prisma.bug.findFirst({
    where: { ...scope, isDeleted: false, ...(parsed.kind === "number" ? { number: parsed.number } : { id: parsed.id }) },
    select: { id: true },
  });
  if (!bug) refuse(404, "not_found", "Issue not found.");
  return moveIssueToProject({
    organisationId: scope.organisationId,
    toOrganisationIds: [scope.organisationId],
    bugId: bug.id,
    toProjectId: body.data.toProjectId,
    reason: body.data.reason,
    actor: { kind: "agent", agentId: agent.agentId, ownerId: agent.ownerId },
  });
}
