import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueProject, PROJECT_ID_REQUIRED } from "@/lib/agent-api/issues";
import { prisma } from "@/lib/prisma";
import { claimClock } from "@/lib/claim-clock";
import { checkAgainAt } from "@/lib/agent-api/claims";

export const runtime = "nodejs";

/**
 * GET /api/v1/claims — the live claims of the calling agent's owner (#643): holding an issue, or waiting in its claim
 * window (#claims), each with its clock (`phase`, and when it warns, reopens and expires).
 */
export async function GET(request: NextRequest) {
  return agentIssueRequest(request, "claims.list", "read", null, async (agent) => {
    const params = request.nextUrl.searchParams;
    if (!params.get("projectId")) return NextResponse.json({ error: PROJECT_ID_REQUIRED }, { status: 400 });
    const scope = await issueProject(agent, params);

    const claims = await prisma.issueClaim.findMany({
      where: {
        beneficiaryUserId: agent.ownerId,
        status: { in: ["requested", "active"] },
        releasedAt: null,
        bug: { organisationId: agent.organisationId, projectId: scope.projectId, isDeleted: false },
      },
      select: {
        id: true,
        status: true,
        claimedAt: true,
        windowEndsAt: true,
        clockStartedAt: true,
        deliveredAt: true,
        agent: { select: { inactiveAt: true } },
        agentId: true,
        beneficiaryUserId: true,
        bug: {
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const now = new Date();
    return NextResponse.json({
      claims: claims.map((c) => {
        const clock = claimClock({ ...c, inactiveAt: c.agent?.inactiveAt ?? null }, now);
        return {
          id: c.id,
          status: c.status,
          phase: clock.phase,
          agent_id: c.agentId,
          beneficiary_user_id: c.beneficiaryUserId,
          claimed_at: c.claimedAt?.toISOString() ?? null,
          window_ends_at: clock.windowEndsAt?.toISOString() ?? null,
          // #1658: a waiting claim says when to read it again (GET /api/v1/claims/{id}).
          check_again_at: c.status === "requested" && clock.windowEndsAt ? checkAgainAt(clock.windowEndsAt).toISOString() : null,
          warn_at: clock.warnAt?.toISOString() ?? null,
          reopen_at: clock.reopenAt?.toISOString() ?? null,
          expire_at: clock.expireAt?.toISOString() ?? null,
          issue_id: c.bug.id,
          issue_number: c.bug.number,
          issue_title: c.bug.title,
          issue_status: c.bug.status,
        };
      }),
    });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
