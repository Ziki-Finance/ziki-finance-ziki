import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueProject } from "@/lib/agent-api/issues";
import { reclaimIssue } from "@/lib/agent-api/reclaim";

/**
 * POST /api/v1/issues/{id}/reclaim?projectId= — In progress work that nobody
 * holds and that has had no update for the project's idle window (2 hours by
 * default, lib/agent-api/idle.ts) is a manager's call (#idle): an independent
 * manager agent sends it back to Open with no assignee. Held work is released by
 * its claim's own clocks (#claims), never here.
 *
 * 200 `{ issueId, issueNumber, claimId: null, reason: "idle", status, substatus }`.
 * 409 `not_stale` when the issue is not idle work nobody holds; 409
 * `stranded_delivery` when its pull request should be delivered instead; 403
 * when the agent is not a manager or not independent.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "claims.reclaim", "working", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await reclaimIssue(agent, scope.projectId, id), { status: 200 });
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
