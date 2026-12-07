import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { agentReplyLineComment, lineCommentReplySchema } from "@/lib/agent-api/line-comments";

/** POST /api/v1/issues/{id}/line-comments/{commentId}/replies (#694): reply under a line comment: `{ "body": "…" }`. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; commentId: string }> }) {
  const { id, commentId } = await context.params;
  return agentIssueRequest(request, "issues.line_comment_reply", "working", id, async (agent) => {
    const input = lineCommentReplySchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
    return NextResponse.json(await agentReplyLineComment(agent, scope, id, commentId, input), { status: 201 });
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
