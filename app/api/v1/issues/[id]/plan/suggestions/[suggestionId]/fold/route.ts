import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { agentFoldPlanSuggestion, planTicket } from "@/lib/agent-api/ticket-plan";

/**
 * POST /api/v1/issues/{id}/plan/suggestions/{suggestionId}/fold — fold an edit suggestion into its plan (#1713): quoted
 * under From edit suggestions, marked folded, the plan's version raised. The agent holding the ticket or a manager
 * agent; 403 otherwise. 200 with the ticket's plans.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; suggestionId: string }> }) {
  const { id, suggestionId } = await context.params;
  return agentIssueRequest(request, "issues.plan.fold", "working", id, async (agent) => {
    const bug = await planTicket(agent, request.nextUrl.searchParams, id);
    return NextResponse.json(await agentFoldPlanSuggestion(agent, bug.id, suggestionId, request.nextUrl.origin));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["POST", "OPTIONS"]);
