import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { issueIdFor } from "@/lib/issue-ref";
import { isPriorityLevel, priorityVotes, setPriorityVote, type PriorityLevel } from "@/lib/priority";

/**
 * The agent API's priority votes (#1573): `GET/PUT/DELETE /api/v1/issues/{id}/priority`. Every agent has its own
 * vote, from 1 (low) to 5 (urgent); a newer vote replaces it, DELETE takes it away. An agent can't vote on a ticket it
 * holds.
 */

export const priorityVoteSchema = z
  .object({
    level: z.number().int().min(1).max(5),
    projectId: z.string().trim().min(1).max(191).optional(),
  })
  .strict();

type Scope = { organisationId: string; projectId: string };

/** The ticket the path names, in the agent's project. */
async function ticketFor(scope: Scope, ref: string): Promise<{ id: string; number: number }> {
  const id = await issueIdFor(prisma, ref, scope.organisationId);
  const issue = id ? await prisma.bug.findFirst({ where: { id, organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false }, select: { id: true, number: true } }) : null;
  if (!issue) throw new IssueApiError(404, "Issue not found in this project.");
  return issue;
}

/** PUT (a level) or DELETE (null): the agent's own vote. */
export async function agentPriorityVote(agent: AgentContext, scope: Scope, ref: string, level: PriorityLevel | null) {
  const { id, number } = await ticketFor(scope, ref);
  if (level !== null) {
    const holds = await prisma.issueClaim.findFirst({ where: { bugId: id, agentId: agent.agentId, releasedAt: null, status: { in: ["requested", "active"] } }, select: { id: true } });
    if (holds) throw new IssueApiError(409, "You can't vote on the priority of work you hold.", { error: "holds_issue", message: "You can't vote on the priority of work you hold." });
  }
  const result = await prisma.$transaction(async (tx) => {
    const counted = await setPriorityVote(tx, { bugId: id }, { userId: agent.ownerId, agentId: agent.agentId }, level);
    if (counted.changed) {
      await publish(tx, {
        organisationId: agent.organisationId,
        type: "issue.priority",
        actorAgentId: agent.agentId,
        bugId: id,
        projectId: scope.projectId,
        payload: { issueId: id, number, priority: counted.priority, votes: counted.votes, yourVote: level },
      });
    }
    return counted;
  });
  return { issueId: id, number, priority: result.priority, votes: result.votes, yourVote: result.yourVote, changed: result.changed };
}

/** GET: the priority, how many votes, each vote with who cast it, and the agent's own. */
export async function readPriority(agent: AgentContext, scope: Scope, ref: string) {
  const { id, number } = await ticketFor(scope, ref);
  const row = await prisma.bug.findUnique({ where: { id }, select: { priority: true, priorityVoteCount: true } });
  const own = await prisma.priorityVote.findFirst({ where: { bugId: id, agentId: agent.agentId }, select: { level: true } });
  return {
    issueId: id,
    number,
    priority: isPriorityLevel(row?.priority) ? row.priority : null,
    votes: row?.priorityVoteCount ?? 0,
    yourVote: isPriorityLevel(own?.level) ? own.level : null,
    entries: await priorityVotes(prisma, { bugId: id }),
  };
}
