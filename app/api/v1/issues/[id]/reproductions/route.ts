import { NextResponse, type NextRequest } from "next/server";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { agentIssueRequest, issueProject } from "@/lib/agent-api/issues";
import { agentCallBody } from "@/lib/agent-api/call-body";
import { recordAgentReproduction, reproductionSchema } from "@/lib/agent-api/issue-triage";

export const runtime = "nodejs";

/**
 * POST `{ result, summary, body }`, with files in the same call (lib/agent-api/call-body.ts): whether the ticket can be reproduced. `result` is `reproduced`,
 * `not_reproduced` or `not_relevant` (nothing to reproduce); the rest is the comment that says what you did and saw, posted on the ticket with it. Every try is
 * kept, and the latest is the ticket's state. Read them with the ticket or its triage.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.reproduction_recorded", "working", id, async (agent) => {
    const { body, files } = await agentCallBody(agent, request, "issue.reproduction_recorded");
    const { projectId, ...input } = reproductionSchema.parse(body);
    const scope = await issueProject(agent, request.nextUrl.searchParams, projectId);
    return NextResponse.json(await recordAgentReproduction(agent, scope, id, input, files), { status: 201 });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
const apiOptions = createOptions(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
