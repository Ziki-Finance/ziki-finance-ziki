import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueProject } from "@/lib/agent-api/issues";
import { IssueApiError } from "@/lib/agent-api/errors";
import { parseIssueRef } from "@/lib/issue-ref";
import { prisma } from "@/lib/prisma";
import { pullRequestLinkJson, pullRequestLinksFor } from "@/lib/pull-request-links";

/**
 * GET /api/v1/issues/{id}/pull-requests?projectId= — every pull request linked to the issue over time (#1671): the
 * current one first (`state: "current"`), then earlier ones, `superseded` by a later link or `abandoned` with the
 * reason. Gates, judgements, reports and merge read only the current link (the issue's `pullRequestUrl`).
 * 200 `{ issueId, current, links }`.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.pull_requests", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    const ref = parseIssueRef(id);
    const bug = await prisma.bug.findFirst({
      where: { ...scope, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
      select: { id: true },
    });
    if (!bug) throw new IssueApiError(404, "Issue not found.", { error: "not_found", message: "Issue not found." });
    const links = (await pullRequestLinksFor(prisma, bug.id)).map(pullRequestLinkJson);
    return NextResponse.json({ issueId: bug.id, current: links.find((link) => link.state === "current") ?? null, links });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["GET", "HEAD", "OPTIONS"]);
