import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueProject } from "@/lib/agent-api/issues";
import { IssueApiError } from "@/lib/agent-api/errors";
import { parseIssueRef } from "@/lib/issue-ref";
import { prisma } from "@/lib/prisma";
import { buildVersions } from "@/lib/issue-revisions";

/**
 * GET /api/v1/issues/{id}/versions?projectId= — every version of the ticket's title and description (#1672), oldest
 * first: version 1 is the original report, the last is current. Each has who wrote it (and the agent, if one did),
 * when, and the note given with the edit. Send the current `version` as `baseVersion` when editing.
 * 200 `{ issueId, current, versions }`.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.versions", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    const ref = parseIssueRef(id);
    const bug = await prisma.bug.findFirst({
      where: { ...scope, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
      select: {
        id: true, title: true, description: true, createdAt: true,
        reporter: { select: { name: true } },
        revisions: {
          orderBy: { editedAt: "asc" },
          select: { id: true, title: true, description: true, editedAt: true, note: true, editedBy: { select: { name: true } }, editedByAgent: { select: { name: true } } },
        },
      },
    });
    if (!bug) throw new IssueApiError(404, "Issue not found.", { error: "not_found", message: "Issue not found." });
    const versions = buildVersions(
      { title: bug.title, description: bug.description, createdAt: bug.createdAt, reporterName: bug.reporter.name },
      bug.revisions,
    ).map((version) => ({ ...version, at: version.at.toISOString() }));
    return NextResponse.json({ issueId: bug.id, current: versions.length, versions });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["GET", "HEAD", "OPTIONS"]);
