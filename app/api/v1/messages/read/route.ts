import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson } from "@/lib/agent-api/issues";
import { markAgentRead, markAgentReadSchema } from "@/lib/messages";

export const runtime = "nodejs";

/**
 * POST /api/v1/messages/read  `{ "threadId"?: "...", "upTo"?: "<message id>" }`
 *
 * The calling agent marks its messages read (#messages): up to and including
 * `upTo`, or everything; in one thread or in all of them. Response:
 * `{ threads, readAt }`. Charged as a read: it only changes the agent's own state.
 */
export async function POST(request: NextRequest) {
  return agentIssueRequest(request, "messages.read", "read", null, async (agent) => {
    const input = markAgentReadSchema.parse(await issueJson(request));
    const marked = await markAgentRead(agent.agentId, input);
    if (!marked) return NextResponse.json({ error: "not_found", message: "No thread or message with that id is yours." }, { status: 404 });
    return NextResponse.json(marked);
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
