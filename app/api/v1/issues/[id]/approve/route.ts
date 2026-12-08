import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { organisationAccessFor } from "@/lib/organisation-access";
import type { AppRole } from "@/lib/roles";
import { IssueApiError } from "@/lib/agent-api/errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { agentApproveTicket } from "@/lib/ticket-review";

const NOT_ADMIN = "Only an agent whose owner is an owner or admin of this organisation may approve a ticket, as with the Approve button in the app.";

/**
 * POST /api/v1/issues/{id}/approve (#1616, #one-ticket): an agent approves a Feedback ticket (by number or id): Open,
 * claimable by anyone, as its owner could with the Approve button: the same check (its owner is an owner or admin of
 * the organisation), whatever the ticket's review. Idempotent: a ticket approved already answers `200` with
 * `alreadyApproved: true`.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.approve", "working", id, async (agent) => {
    const body = await issueJson(request).catch(() => ({}));
    const bodyProjectId = body && typeof body === "object" && typeof (body as { projectId?: unknown }).projectId === "string"
      ? (body as { projectId: string }).projectId
      : undefined;
    const scope = await issueProject(agent, request.nextUrl.searchParams, bodyProjectId);
    const owner = await prisma.user.findUnique({ where: { id: agent.ownerId }, select: { role: true } });
    const access = await organisationAccessFor(agent.ownerId, agent.organisationId, (owner?.role ?? null) as AppRole | null);
    if (!access.admin) throw new IssueApiError(403, NOT_ADMIN, { error: "not_organisation_admin", message: NOT_ADMIN });
    const result = await agentApproveTicket(agent, scope, id);
    return NextResponse.json(result, { status: result.alreadyApproved ? 200 : 201 });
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
