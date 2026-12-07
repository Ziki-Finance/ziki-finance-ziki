import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentAccess } from "@/lib/category-access";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { issuesForPullRequest } from "@/lib/agent-api/lookups";

/**
 * GET /api/v1/pull-requests/{number}/issues (#1631): the open tickets linked to a pull request, in every project of
 * the organisation: the issues it is linked to, and those a delivery named it on. `?repo=owner/name` narrows it to one
 * repository; `?state=all` includes Live and Closed ones. To check what a pull request covers, and to tidy up after a
 * merge.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ number: string }> }) {
  const { number } = await context.params;
  return agentIssueRequest(request, "pull_requests.issues", "read", null, async (agent) => {
    return NextResponse.json(await issuesForPullRequest((await agentAccess(agent)).db, agent.organisationId, number, request.nextUrl.searchParams));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
