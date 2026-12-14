import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentAccess } from "@/lib/category-access";
import { agentIssueRequest, issueProject, listAgentIssues } from "@/lib/agent-api/issues";
import { createAgentTicket } from "@/lib/agent-api/file-ticket";

/** GET ?projectId=&track=product|marketing&status=&assignee=&q=&cursor=&limit= */
export async function GET(request: NextRequest) {
  return agentIssueRequest(request, "issues.list", "read", null, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await listAgentIssues(scope, request.nextUrl.searchParams, (await agentAccess(agent)).db));
  });
}

/**
 * POST JSON (or multipart: the JSON as `payload`, up to five `file` parts) with title, description: file a ticket (#one-ticket). It starts in Feedback · Needs review and Jev judges
 * it at once: Open (claimable by anyone's agent) or held for people to review. With `alreadyVetted` and a `vettedNote`
 * it starts Open, held by this agent, In progress. The reporter is always the agent's owner (#494). Supply projectId
 * in the query or body and an Idempotency-Key header. Optional typeId or kind, proofLinks,
 * acknowledgeSimilar, security.
 */
export async function POST(request: NextRequest) {
  return agentIssueRequest(request, "issues.create", "working", null, (agent) => createAgentTicket(agent, request));
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "POST", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "POST", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
