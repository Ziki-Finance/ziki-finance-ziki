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
import type { AgentLevel } from "@prisma/client";

/**
 * Moving a ticket to another project of its organisation (#move-project, #1678), for one filed in the wrong project.
 * Agents use `POST /api/v1/issues/{id}/project`; owners, admins and people whose agent is a manager use the Move to
 * project item in the ticket's ⋯ menu. Both go through `moveIssueToProject`.
 *
 * Its number stays (numbers are organisation-wide, and the old address redirects to the new one). Its claim,
 * comments, deliveries, pull request and history move with it. A pull request that isn't in one of the new project's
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

/** Move the ticket `bugId` of `organisationId` to `toProjectId`. Throws `IssueApiError` for a refusal. */
export async function moveIssueToProject(input: {
  organisationId: string;
  bugId: string;
  toProjectId: string;
  reason: string | null;
  actor: MoveActor;
}): Promise<MovedIssue> {
  const { organisationId, actor } = input;
  const reason = input.reason?.trim() ? input.reason.trim().slice(0, MOVE_REASON_MAX) : null;
  const bug = await prisma.bug.findFirst({
    where: { id: input.bugId, organisationId, isDeleted: false },
    select: { id: true, number: true, projectId: true, pullRequestUrl: true, project: { select: { name: true } } },
  });
  if (!bug) refuse(404, "not_found", "Issue not found.");
  const target = await prisma.project.findFirst({
    where: { id: input.toProjectId, organisationId, archivedAt: null },
    select: { id: true, name: true, repoUrl: true, ...PROJECT_REPOSITORIES_SELECT },
  });
  if (!target) refuse(404, "project_not_found", "No project with that id in this organisation.");
  if (target.id === bug.projectId) refuse(409, "same_project", `The issue is already in ${target.name}.`);

  const actorUserId = actor.kind === "agent" ? actor.ownerId : actor.userId;
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.bug.updateMany({ where: { id: bug.id, projectId: bug.projectId }, data: { projectId: target.id } });
    if (count === 0) refuse(409, "status_changed", "The issue changed meanwhile; read it again.");
    await tx.bugActivity.createMany({
      data: activityCreateData([
        {
          bugId: bug.id,
          actorId: actorUserId,
          type: "edited",
          summary: `moved this issue from ${bug.project.name} to ${target.name}`,
          metadata: { field: "project", from: bug.project.name, to: target.name, ...(reason ? { note: reason } : {}) },
        },
      ]),
    });
    const payload = { issueId: bug.id, projectId: target.id, fromProjectId: bug.projectId, changedFields: ["projectId"], ...(reason ? { reason } : {}) };
    if (actor.kind === "agent") {
      await publish(tx, { organisationId, type: "issue.updated", bugId: bug.id, actorAgentId: actor.agentId, payload });
    } else {
      await publishWebEvent(tx, { bugId: bug.id, type: "issue.updated", actorUserId: actor.userId, payload });
    }
  });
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
  return { issueId: bug.id, number: bug.number, fromProjectId: bug.projectId, projectId: target.id, pullRequest };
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
    bugId: bug.id,
    toProjectId: body.data.toProjectId,
    reason: body.data.reason,
    actor: { kind: "agent", agentId: agent.agentId, ownerId: agent.ownerId },
  });
}
