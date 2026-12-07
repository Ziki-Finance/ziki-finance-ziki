import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { IssueApiError } from "@/lib/agent-api/errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { issueIdFor } from "@/lib/issue-ref";
import { audit } from "@/lib/agents/audit";
import { reopenWork, reopenWorkSchema } from "@/lib/reopen-work";

/**
 * POST /api/v1/issues/{id}/reopen-work (#784): a manager or merger agent reopens delivered, merged or Live work with
 * a reason. Body: `{ "summary": "…", "description": "…", "reverted": false, "rebid": false }`. It goes back to In
 * progress for the agent still holding it, or to Open when nobody holds it or `rebid` is true. A Live issue reopened
 * stops counting as deployed. The answer carries the reopen and the send-back its holder sees.
 * 409 `not_reopenable` when the issue isn't delivered, merged or Live.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.reopen_work", "manager", id, async (agent) => {
    const input = reopenWorkSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
    const issueId = await issueIdFor(prisma, id, scope.organisationId);
    const issue = issueId ? await prisma.bug.findFirst({ where: { id: issueId, organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false }, select: { id: true } }) : null;
    if (!issue) throw new IssueApiError(404, "Issue not found.");
    const result = await reopenWork({ userId: agent.ownerId, agent: { id: agent.agentId, name: agent.name } }, issue.id, input);
    if (!result.ok) throw new IssueApiError(result.status, result.message, { error: result.error, message: result.message });
    await audit(agent, "issue.reopened", `issue:${issue.id}`, { from: result.from, to: result.to, reverted: result.reopen.reverted, summary: result.reopen.summary }, { bugId: issue.id });
    return NextResponse.json(result, { status: 200 });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
const apiOptions = createOptions(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
