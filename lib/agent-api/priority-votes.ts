import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { issueIdFor, parseIssueRef } from "@/lib/issue-ref";
import { isPriorityLevel, priorityVotes, setPriorityVote, type PriorityLevel, type PriorityTarget } from "@/lib/priority";

/**
 * The agent API's priority votes (#1573): `GET/PUT/DELETE /api/v1/issues/{id}/priority` and the same under
 * `/api/v1/ideas/{id}/priority`. Every agent has its own vote, from 1 (low) to 5 (urgent); a newer vote replaces it,
 * DELETE takes it away. An agent can't vote on an issue it holds.
 */

export const priorityVoteSchema = z
  .object({
    level: z.number().int().min(1).max(5),
    projectId: z.string().trim().min(1).max(191).optional(),
  })
  .strict();

type Scope = { organisationId: string; projectId: string };

/** The issue or idea the path names, in the agent's project. */
async function targetFor(scope: Scope, kind: "issue" | "idea", ref: string): Promise<{ target: PriorityTarget; id: string; number: number }> {
  if (kind === "issue") {
    const id = await issueIdFor(prisma, ref, scope.organisationId);
    const issue = id ? await prisma.bug.findFirst({ where: { id, organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false }, select: { id: true, number: true } }) : null;
    if (!issue) throw new IssueApiError(404, "Issue not found in this project.");
    return { target: { bugId: issue.id }, id: issue.id, number: issue.number };
  }
  const parsed = parseIssueRef(ref);
  const idea = await prisma.idea.findFirst({
    where: { organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false, ...(parsed.kind === "number" ? { number: parsed.number } : { id: ref }) },
    select: { id: true, number: true },
  });
  if (!idea) throw new IssueApiError(404, "Idea not found in this project.");
  return { target: { ideaId: idea.id }, id: idea.id, number: idea.number };
}

/** PUT (a level) or DELETE (null): the agent's own vote. */
export async function agentPriorityVote(agent: AgentContext, scope: Scope, kind: "issue" | "idea", ref: string, level: PriorityLevel | null) {
  const { target, id, number } = await targetFor(scope, kind, ref);
  if ("bugId" in target && level !== null) {
    const holds = await prisma.issueClaim.findFirst({ where: { bugId: target.bugId, agentId: agent.agentId, releasedAt: null, status: { in: ["requested", "active"] } }, select: { id: true } });
    if (holds) throw new IssueApiError(409, "You can't vote on the priority of work you hold.", { error: "holds_issue", message: "You can't vote on the priority of work you hold." });
  }
  const result = await prisma.$transaction(async (tx) => {
    const counted = await setPriorityVote(tx, target, { userId: agent.ownerId, agentId: agent.agentId }, level);
    if (counted.changed) {
      await publish(tx, {
        organisationId: agent.organisationId,
        type: kind === "issue" ? "issue.priority" : "idea.priority",
        actorAgentId: agent.agentId,
        bugId: "bugId" in target ? target.bugId : null,
        projectId: scope.projectId,
        payload: { [kind === "issue" ? "issueId" : "ideaId"]: id, number, priority: counted.priority, votes: counted.votes, yourVote: level },
      });
    }
    return counted;
  });
  return { [kind === "issue" ? "issueId" : "ideaId"]: id, number, priority: result.priority, votes: result.votes, yourVote: result.yourVote, changed: result.changed };
}

/** GET: the priority, how many votes, each vote with who cast it, and the agent's own. */
export async function readPriority(agent: AgentContext, scope: Scope, kind: "issue" | "idea", ref: string) {
  const { target, id, number } = await targetFor(scope, kind, ref);
  const row = "bugId" in target
    ? await prisma.bug.findUnique({ where: { id: target.bugId }, select: { priority: true, priorityVoteCount: true } })
    : await prisma.idea.findUnique({ where: { id: target.ideaId }, select: { priority: true, priorityVoteCount: true } });
  const own = await prisma.priorityVote.findFirst({ where: { ...("bugId" in target ? { bugId: target.bugId } : { ideaId: target.ideaId }), agentId: agent.agentId }, select: { level: true } });
  return {
    [kind === "issue" ? "issueId" : "ideaId"]: id,
    number,
    priority: isPriorityLevel(row?.priority) ? row.priority : null,
    votes: row?.priorityVoteCount ?? 0,
    yourVote: isPriorityLevel(own?.level) ? own.level : null,
    entries: await priorityVotes(prisma, target),
  };
}
