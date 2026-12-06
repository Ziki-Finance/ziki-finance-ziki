import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { agentThreads } from "@/lib/messages";

export const runtime = "nodejs";

/**
 * GET /api/v1/messages/threads
 *
 * The calling agent's threads (#messages): its default thread first, then the
 * sessions people opened with it, newest first, each with `unread`, what people
 * and Ziki wrote since the agent last marked it read. Charged as a read.
 */
export async function GET(request: NextRequest) {
  return agentIssueRequest(request, "messages.threads", "read", null, async (agent) => {
    const threads = await agentThreads(agent.agentId);
    return NextResponse.json({ threads, unread: threads.reduce((sum, thread) => sum + thread.unread, 0) });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
