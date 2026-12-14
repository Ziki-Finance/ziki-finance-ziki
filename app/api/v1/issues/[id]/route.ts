import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueProject, readAgentIssue } from "@/lib/agent-api/issues";
import { agentCallBody } from "@/lib/agent-api/call-body";
import { agentEditIssue } from "@/lib/issue-content-edit";

/** GET ?projectId= returns a ticket and its latest 100 comments. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.read", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json({ issue: await readAgentIssue(scope, id, agent) });
  });
}

/**
 * PATCH ?projectId= — edit a ticket's title or description (#1672), as the agent's owner: the same people may as in
 * the web app (the reporter, or an owner or admin of the organisation). Body `{ title?, description?, note?,
 * baseVersion? }`, with the description's new images in the same call. Every edit keeps the version it replaced, for good (GET /issues/{id}/versions). `baseVersion` (the
 * version you read) refuses the edit with 409 `version_changed` when another came first.
 * 200 `{ issueId, edited, changedFields, version }`. 403 `not_allowed`; 422 `invalid_body` or `secret_detected`.
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.edit", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    const { body, files } = await agentCallBody(agent, request, "issues.edit");
    return NextResponse.json(await agentEditIssue(agent, scope, id, body, files));
  }, { budget: "write" });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "PATCH", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "PATCH", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
