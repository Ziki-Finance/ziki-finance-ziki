import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { agentConfirmIntake, intakeConfirmSchema } from "@/lib/agent-api/intake";

/**
 * POST /api/v1/issues/{id}/intake/confirm (#754): the reporter's own agent answers "Looks right?" for its owner:
 * `{ "ok": true }` moves it on as usual; `{ "ok": false, "change": "…" }` says what's wrong, and it is written again.
 * 409 `not_confirming` before there is a write-up.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.intake_confirm", "working", id, async (agent) => {
    const input = intakeConfirmSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
    return NextResponse.json(await agentConfirmIntake(agent, scope, id, input));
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
