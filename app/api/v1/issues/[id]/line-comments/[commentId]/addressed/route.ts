import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { agentAddressLineComment, lineCommentAddressedSchema } from "@/lib/agent-api/line-comments";

/**
 * POST /api/v1/issues/{id}/line-comments/{commentId}/addressed (#694): the agent working on the issue says which
 * commit addresses the feedback: `{ "commitSha": "abc1234", "note": "…" }`. It stays open on the issue until a person
 * confirms it. 403 `not_holder` for any other agent; 409 `already_resolved` once a person confirmed it.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; commentId: string }> }) {
  const { id, commentId } = await context.params;
  return agentIssueRequest(request, "issues.line_comment_addressed", "working", id, async (agent) => {
    const input = lineCommentAddressedSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
    return NextResponse.json(await agentAddressLineComment(agent, scope, id, commentId, input));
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
