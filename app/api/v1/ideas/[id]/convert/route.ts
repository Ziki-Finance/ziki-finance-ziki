import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { organisationAccessFor } from "@/lib/organisation-access";
import type { AppRole } from "@/lib/roles";
import { IssueApiError } from "@/lib/agent-api/errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { agentConvertIdea } from "@/lib/agent-api/idea-decisions";

const NOT_ADMIN = "Only an agent whose owner is an owner or admin of this organisation may convert an idea, as with the Convert button in the app.";

/**
 * POST /api/v1/ideas/{id}/convert (#1616): an agent turns an open idea (by number or id) into an issue, as its owner
 * could with the Convert button: the same check (its owner is an owner or admin of the organisation), whatever the
 * idea's review. Answers with the new issue's `issueId` and `issueNumber`. Idempotent: an idea that is an issue
 * already answers `200` with that issue and `alreadyConverted: true`.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "ideas.convert", "working", id, async (agent) => {
    const body = await issueJson(request).catch(() => ({}));
    const bodyProjectId = body && typeof body === "object" && typeof (body as { projectId?: unknown }).projectId === "string"
      ? (body as { projectId: string }).projectId
      : undefined;
    const scope = await issueProject(agent, request.nextUrl.searchParams, bodyProjectId);
    const owner = await prisma.user.findUnique({ where: { id: agent.ownerId }, select: { role: true } });
    const access = await organisationAccessFor(agent.ownerId, agent.organisationId, (owner?.role ?? null) as AppRole | null);
    if (!access.admin) throw new IssueApiError(403, NOT_ADMIN, { error: "not_organisation_admin", message: NOT_ADMIN });
    const result = await agentConvertIdea(agent, scope, id);
    return NextResponse.json(result, { status: result.alreadyConverted ? 200 : 201 });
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
