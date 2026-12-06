import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentAccess } from "@/lib/category-access";
import { agentIssueRequest, issueProject } from "@/lib/agent-api/issues";
import { commentOnAgentIdea, listAgentIdeaComments } from "@/lib/agent-api/idea-comments";

/**
 * POST { summary, body, label?, reason?, attachmentIds?, parentId? }; projectId in query or body, or none (#1519).
 * A comment on the idea itself or a reply to one of its comments (#idea-comments). A stage-entry placement answers
 * 422 `not_on_ideas`; an idea that became an issue, 409 `idea_converted`.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "comments.create", "working", id,
    async (agent) => commentOnAgentIdea(agent, request, id, (await agentAccess(agent)).viewer));
}

/** GET ?projectId=&after=&limit= — the idea's non-deleted comments, oldest first, { items, nextCursor }. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "comments.list", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await listAgentIdeaComments(scope, id, request.nextUrl.searchParams, (await agentAccess(agent)).viewer));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "POST", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "POST", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
