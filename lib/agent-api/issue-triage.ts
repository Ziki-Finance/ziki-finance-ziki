import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { agentCommentSchema, postAgentComment } from "@/lib/agent-api/issues";
import type { CallFile } from "@/lib/call-files";
import { agentAccess } from "@/lib/category-access";
import { issueIdFor } from "@/lib/issue-ref";
import { readTriage, recordReproduction, triageTicket, triageTypes, type TriageInput } from "@/lib/issue-triage";
import { REPRODUCTION_RESULTS } from "@/lib/triage-labels";

/** The agent API's triage: `GET/POST /api/v1/issues/{id}/triage` and `POST /api/v1/issues/{id}/reproductions`. */

type Scope = { organisationId: string; projectId: string };

async function ticketFor(scope: Scope, ref: string): Promise<{ id: string; number: number }> {
  const id = await issueIdFor(prisma, ref, scope.organisationId);
  const issue = id ? await prisma.bug.findFirst({ where: { id, ...scope, isDeleted: false }, select: { id: true, number: true } }) : null;
  if (!issue) throw new IssueApiError(404, "Issue not found.");
  return issue;
}

export async function readAgentTriage(agent: AgentContext, scope: Scope, ref: string) {
  const { id, number } = await ticketFor(scope, ref);
  const { viewer } = await agentAccess(agent);
  return { issueId: id, number, triage: await readTriage(id), types: await triageTypes(prisma, scope.organisationId, viewer) };
}

export async function triageAgentIssue(agent: AgentContext, scope: Scope, ref: string, input: TriageInput) {
  const { id, number } = await ticketFor(scope, ref);
  const { viewer } = await agentAccess(agent);
  await prisma.$transaction(async (tx) => {
    const result = await triageTicket(tx, { id, organisationId: scope.organisationId }, { userId: agent.ownerId, agentId: agent.agentId }, viewer, input);
    if (!result.ok) throw new IssueApiError(result.status, result.message, { error: result.error, message: result.message, ...(result.types ? { types: result.types } : {}) });
    const set = { typeId: result.typeId, type: result.typeName, priority: input.priority, severity: input.severity, domain: input.domain ?? null };
    await audit(agent, "issue.triaged", `issue:${id}`, set, { db: tx, bugId: id });
    await publish(tx, { organisationId: scope.organisationId, type: "issue.triaged", actorAgentId: agent.agentId, bugId: id, projectId: scope.projectId, payload: { issueId: id, number, ...set } });
  });
  return { issueId: id, number, triage: await readTriage(id) };
}

export const reproductionSchema = agentCommentSchema
  .omit({ deliveryId: true, mergeReviewId: true, parentId: true, label: true, reason: true })
  .extend({ result: z.enum(REPRODUCTION_RESULTS) })
  .strict();

export async function recordAgentReproduction(agent: AgentContext, scope: Scope, ref: string, input: Omit<z.infer<typeof reproductionSchema>, "projectId">, files: readonly CallFile[]) {
  const { result, ...comment } = input;
  const posted = await postAgentComment(agent, scope, ref, comment, files, async (tx, { id: commentId, bugId }) => {
    const reproduction = await recordReproduction(tx, { bugId, commentId, result, actor: { userId: agent.ownerId, agentId: agent.agentId } });
    await audit(agent, "issue.reproduction_recorded", `issue:${bugId}`, { result, commentId }, { db: tx, bugId });
    await publish(tx, {
      organisationId: scope.organisationId, type: "issue.reproduction_recorded", actorAgentId: agent.agentId, bugId, projectId: scope.projectId,
      payload: { issueId: bugId, reproductionId: reproduction.id, result, commentId },
    });
  });
  return { issueId: posted.bugId, comment: posted, triage: await readTriage(posted.bugId!) };
}
