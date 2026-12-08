import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { agentAnswerIntake, intakeAnswerSchema } from "@/lib/agent-api/intake";

/**
 * POST /api/v1/issues/{id}/intake/answers (#754): the reporter's own agent answers one follow-up question for its
 * owner: `{ "position": 1, "answer": "…" }`, or a screenshot already attached to the ticket as `attachmentId`. A
 * newer answer replaces the old one. 403 `not_reporter` for any other agent; 409 `not_asking` once it is written up.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.intake_answer", "working", id, async (agent) => {
    const input = intakeAnswerSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
    return NextResponse.json(await agentAnswerIntake(agent, scope, id, input));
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
