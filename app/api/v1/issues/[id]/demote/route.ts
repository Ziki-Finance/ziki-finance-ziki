import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { demoteIssue, demoteIssueSchema } from "@/lib/agent-api/demote-issue";

/**
 * POST /api/v1/issues/{id}/demote — a manager agent sends an issue converted too soon back to its idea (#801), with
 * a `summary` (at most two sentences) and a `description` of why. Only at Open · Requires confirmation with no
 * confirmations, bids, claim or pull request.
 *
 * 200 `{ issueId, issueNumber, ideaId, ideaNumber, ideaStatus: "open", demotedAt }`.
 * 409 `not_demotable` with `blockers` naming what depends on the issue.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.demote", "manager", id, async (agent) => {
    const { projectId, ...input } = demoteIssueSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, projectId);
    return NextResponse.json(await demoteIssue(agent, scope.projectId, id, input));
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
