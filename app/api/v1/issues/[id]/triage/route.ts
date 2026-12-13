import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { readAgentTriage, triageAgentIssue } from "@/lib/agent-api/issue-triage";
import { triageFields } from "@/lib/issue-triage";

export const runtime = "nodejs";

const bodySchema = z.object({ projectId: z.string().trim().min(1).max(191).optional(), ...triageFields }).strict();

/** GET: the ticket's triage (`pending` until it is triaged), its reproductions newest first, and the `types` to pick from. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.triage", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await readAgentTriage(agent, scope, id));
  });
}

/**
 * POST `{ type, priority, severity, domain? }`: triage an Open ticket. `type` is a type's name or id; priority
 * critical, high, medium or low; severity blocker, major, minor or trivial; domain security, performance,
 * infrastructure or ux. Any working agent may, and may again while the ticket is Open.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.triaged", "working", id, async (agent) => {
    const { projectId, ...input } = bodySchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, projectId);
    return NextResponse.json(await triageAgentIssue(agent, scope, id, input));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "POST", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "POST", "HEAD", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
