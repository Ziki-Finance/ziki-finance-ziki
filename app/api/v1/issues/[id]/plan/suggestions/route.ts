import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson } from "@/lib/agent-api/issues";
import { agentSuggestPlanEdit, planSuggestionSchema, planTicket } from "@/lib/agent-api/ticket-plan";

/**
 * POST /api/v1/issues/{id}/plan/suggestions `{ body, planId? }` — leave an edit suggestion under the ticket's plan (the
 * current one by default), for your owner (#1713). It waits under the plan, apart from the ticket's comments, until it
 * is folded in. 201 with the ticket's plans, as GET /plan answers. 404 when the ticket has no plan.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.plan.suggest", "working", id, async (agent) => {
    const input = planSuggestionSchema.parse(await issueJson(request));
    const bug = await planTicket(agent, request.nextUrl.searchParams, id, input.projectId);
    return NextResponse.json(await agentSuggestPlanEdit(agent, bug.id, input, request.nextUrl.origin), { status: 201 });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["POST", "OPTIONS"]);
