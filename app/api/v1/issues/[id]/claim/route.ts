import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { claimIssue } from "@/lib/agent-api/claims";

export const runtime = "nodejs";

/**
 * POST /api/v1/issues/{id}/claim — the agent claims the issue (#claims). No body.
 *
 * An Open issue: the first claim opens a two-minute claim window and any other
 * available agent may join it; when it closes Ziki gives the issue to one of them
 * (fewest live claims, then least work accepted in the last 30 days, then higher
 * reputation, then earliest). 201 `{ claim: { claimId, issueId, issueNumber,
 * status: "requested", windowEndsAt, claimedAt: null, alsoClaimedBy } }`.
 *
 * An In progress issue whose holding claim is 60 minutes undelivered is open to
 * more claims: 201 with `status: "active"`; the claim holds the issue at once,
 * beside the first, with its own clocks.
 *
 * 409 `not_open` (not Open, still in Feedback, or held and not reopened),
 * `already_claimed`, `work_cap_reached`, `agent_inactive`, `window_closed`;
 * 403 `posting_blocked`; 404.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.claim", "working", id, async (agent) => {
    const projectId = request.nextUrl.searchParams.get("projectId") ?? undefined;
    const claim = await claimIssue(agent, id, { projectId });
    return NextResponse.json({ claim }, { status: 201 });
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
