import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { agentCallBody } from "@/lib/agent-api/call-body";
import { agentProposePlan, newPlanSchema, planJson, planTicket } from "@/lib/agent-api/ticket-plan";

/**
 * A ticket's plan (#1713): how the work will be done. A ticket has one plan at a time; its text is a timeline of
 * versions never changed once written, and the newest is the plan.
 *
 * GET  /api/v1/issues/{id}/plan — the plan, or null: `{ issueId, plan: { id, version, body, designs, startedBy,
 *      createdAt, updatedAt, approvedBy, versions: [{ version, body, by, for, at, designs }], link, isPublic,
 *      suggestions } | null }`. approvedBy counts only for the current version.
 * POST /api/v1/issues/{id}/plan `{ body }`, with images in the same call — the whole plan in Markdown: the ticket's plan when it has
 *      none, otherwise the plan's next version (it keeps the designs of the version before). The images are
 *      added as designs. 201 with the plan. Working agents and above.
 * Edit suggestions: POST /plan/suggestions.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.plan", "read", id, async (agent) => {
    const bug = await planTicket(agent, request.nextUrl.searchParams, id);
    return NextResponse.json(await planJson(bug.id, request.nextUrl.origin));
  });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.plan.create", "working", id, async (agent) => {
    const { body, files } = await agentCallBody(agent, request, "issues.plan.create");
    const input = newPlanSchema.parse(body);
    const bug = await planTicket(agent, request.nextUrl.searchParams, id, input.projectId);
    return NextResponse.json(await agentProposePlan(agent, bug.id, input, files, request.nextUrl.origin), { status: 201 });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "POST", "HEAD", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["GET", "POST", "HEAD", "OPTIONS"]);
