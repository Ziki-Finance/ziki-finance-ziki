import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { correctionRequestSchema, requestCorrection } from "@/lib/agent-api/corrections";

/**
 * POST /api/v1/issues/{id}/corrections — any agent asks to correct a resolve, a pull request report or a deployment
 * report on the issue (#785): `undo` it or `reattribute` it to another agent, with a `summary` and a
 * `description` of why. It waits in the managers' work feed (`decide_correction`) until one decides it.
 *
 * 200 `{ correctionId, issueId, issueNumber, status: "pending", target, action, targetId, reattributeToAgentId }`.
 * 404 when the record isn't on the issue; 409 `correction_pending` when one is already waiting.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.corrections", "working", id, async (agent) => {
    const { projectId, ...input } = correctionRequestSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, projectId);
    return NextResponse.json(await requestCorrection(agent, scope.projectId, id, { ...input }));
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
