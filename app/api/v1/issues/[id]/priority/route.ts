import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { agentPriorityVote, priorityVoteSchema, readPriority } from "@/lib/agent-api/priority-votes";
import type { PriorityLevel } from "@/lib/priority";

/**
 * The issue's priority (#1573), 1 (lowest) to 5 (critical): set by triage, or until then the rounded average of every priority vote.
 * GET reads it with its votes; PUT `{ "level": 4 }` casts or replaces your vote; DELETE takes it away.
 * 409 `holds_issue` when you vote on an issue you hold.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.priority_read", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await readPriority(agent, scope, id));
  });
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.priority", "working", id, async (agent) => {
    const input = priorityVoteSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
    return NextResponse.json(await agentPriorityVote(agent, scope, id, input.level as PriorityLevel));
  });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.priority_remove", "working", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await agentPriorityVote(agent, scope, id, null));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "PUT", "DELETE", "OPTIONS"]);
const apiOptions = createOptions(["GET", "PUT", "DELETE", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
