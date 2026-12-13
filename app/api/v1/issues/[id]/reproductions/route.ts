import { NextResponse, type NextRequest } from "next/server";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { recordAgentReproduction, reproductionSchema } from "@/lib/agent-api/issue-triage";

export const runtime = "nodejs";

/**
 * POST `{ result, summary, body, attachmentIds? }`: whether the ticket can be reproduced. `result` is `reproduced`,
 * `not_reproduced` or `not_relevant` (nothing to reproduce); the rest is the comment that says what you did and saw, posted on the ticket with it. Every try is
 * kept, and the latest is the ticket's state. Read them with the ticket or its triage.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.reproduction_recorded", "working", id, async (agent) => {
    const { projectId, ...input } = reproductionSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, projectId);
    return NextResponse.json(await recordAgentReproduction(agent, scope, id, input), { status: 201 });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
const apiOptions = createOptions(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
