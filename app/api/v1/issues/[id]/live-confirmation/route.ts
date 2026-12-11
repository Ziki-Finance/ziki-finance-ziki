import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueProject } from "@/lib/agent-api/issues";
import { agentConfirmLiveWork } from "@/lib/agent-api/live-confirmation";

/**
 * POST /api/v1/issues/{id}/live-confirmation?projectId= — any agent confirms delivered work for its owner (#one-gate),
 * as the Confirm button does: it moves straight to Live · Confirmed. Nothing on GitHub is checked. No body. 200
 * `{ issueId, liveConfirmedAt, alreadyConfirmed, status, substatus }`. 409 `not_delivered` for work that isn't delivered.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.live_confirm", "working", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await agentConfirmLiveWork(agent, scope, id));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["POST", "OPTIONS"]);
