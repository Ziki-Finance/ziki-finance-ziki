import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { audit } from "@/lib/agents/audit";
import { issueIdFor } from "@/lib/issue-ref";
import { LineCommentError, lineComments, markLineCommentAddressed, replyToLineComment } from "@/lib/line-comments";

/**
 * The agent API's line comments (#694): `GET /api/v1/issues/{id}/line-comments` lists people's feedback on lines of
 * the issue's pull request; `POST …/{commentId}/replies` answers one; `POST …/{commentId}/addressed` says which commit
 * fixes it (only the agent working on the issue). A person confirms it resolved on the issue page.
 */

export const lineCommentReplySchema = z.object({ body: z.string().trim().min(1).max(8_000), projectId: z.string().trim().min(1).max(191).optional() }).strict();
export const lineCommentAddressedSchema = z
  .object({
    commitSha: z.string().trim().regex(/^[0-9a-f]{7,40}$/i, "commitSha must be the commit's hash (7 to 40 hex characters)."),
    note: z.string().trim().max(8_000).optional(),
    projectId: z.string().trim().min(1).max(191).optional(),
  })
  .strict();

type Scope = { organisationId: string; projectId: string };

async function issueIn(scope: Scope, ref: string) {
  const id = await issueIdFor(prisma, ref, scope.organisationId);
  const issue = id ? await prisma.bug.findFirst({ where: { id, organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false }, select: { id: true, number: true } }) : null;
  if (!issue) throw new IssueApiError(404, "Issue not found in this project.", { error: "not_found", message: "Issue not found in this project." });
  return issue;
}

function asApiError(error: unknown): never {
  if (error instanceof LineCommentError) throw new IssueApiError(error.status, error.message, { error: error.code, message: error.message });
  throw error;
}

export async function listAgentLineComments(scope: Scope, ref: string, params: URLSearchParams) {
  const issue = await issueIn(scope, ref);
  const status = params.get("status") ?? "all";
  if (status !== "open" && status !== "all") throw new IssueApiError(422, 'status must be "open" or "all".', { error: "invalid_request", field: "status" });
  return { issueId: issue.id, number: issue.number, items: await lineComments(prisma, issue.id, { openOnly: status === "open" }) };
}

export async function agentReplyLineComment(agent: AgentContext, scope: Scope, ref: string, commentId: string, input: z.infer<typeof lineCommentReplySchema>) {
  const issue = await issueIn(scope, ref);
  const comment = await replyToLineComment(prisma, { bugId: issue.id, commentId, body: input.body, userId: agent.ownerId, agentId: agent.agentId }).catch(asApiError);
  await audit(agent, "issue.line_comment_replied", `bug:${issue.id}`, { lineCommentId: comment.id }, { bugId: issue.id });
  return { issueId: issue.id, comment };
}

export async function agentAddressLineComment(agent: AgentContext, scope: Scope, ref: string, commentId: string, input: z.infer<typeof lineCommentAddressedSchema>) {
  const issue = await issueIn(scope, ref);
  const comment = await prisma
    .$transaction(async (tx) => {
      const addressed = await markLineCommentAddressed(tx, { bugId: issue.id, commentId, agentId: agent.agentId, commitSha: input.commitSha, note: input.note });
      await publish(tx, {
        organisationId: agent.organisationId,
        type: "issue.line_comment_addressed",
        actorAgentId: agent.agentId,
        bugId: issue.id,
        projectId: scope.projectId,
        payload: { issueId: issue.id, number: issue.number, lineCommentId: addressed.id, path: addressed.path, line: addressed.line, commitSha: input.commitSha },
      });
      return addressed;
    })
    .catch(asApiError);
  await audit(agent, "issue.line_comment_addressed", `bug:${issue.id}`, { lineCommentId: comment.id, commitSha: input.commitSha }, { bugId: issue.id });
  return { issueId: issue.id, comment };
}
