import { agentAccess } from "@/lib/category-access";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { issueIdFor } from "@/lib/issue-ref";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import { getHumanApprovalSummary } from "@/lib/human-approval";
import { HUMAN_APPROVAL_KINDS } from "@/lib/human-approval-defaults";

const flagSchema = z
  .object({
    projectId: z.string().trim().min(1).max(191).optional(),
    kind: z.enum(HUMAN_APPROVAL_KINDS),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

/**
 * POST /api/v1/issues/:id/human-approval — flag a ticket as needing human approval of a `kind` (design_change,
 * new_feature or other) under the project's rules, with the rule as its `reason`. It is then held: it can't merge
 * (nor be approved by an owner while in Feedback) until `humanApprovalsNeeded` human members approve. A ticket already
 * flagged keeps its first kind and reason. Not on a closed ticket.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.human_approval", "working", id, async (agent) => {
    const parsed = flagSchema.safeParse(await issueJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "invalid_request", message: `Send a kind (${HUMAN_APPROVAL_KINDS.join(", ")}) and a reason (3–500 characters) naming the rule that applies.` },
        { status: 400 },
      );
    }
    const scope = await issueProject(agent, request.nextUrl.searchParams, parsed.data.projectId);
    const db = (await agentAccess(agent)).db;
    const bugId = await issueIdFor(db, id, scope.organisationId);
    const ticket = bugId
      ? await db.bug.findFirst({ where: { id: bugId, ...scope, isDeleted: false }, select: { id: true, status: true } })
      : null;
    if (!ticket) return NextResponse.json({ error: "Issue not found." }, { status: 404 });
    if (ticket.status === "closed") {
      return NextResponse.json({ error: "A closed ticket can't be flagged for human approval." }, { status: 409 });
    }
    await prisma.bug.updateMany({
      where: { id: ticket.id, humanApprovalKind: null },
      data: { humanApprovalKind: parsed.data.kind, humanApprovalReason: parsed.data.reason },
    });
    await audit(agent, "issue.human_approval_flagged", `issue:${ticket.id}`, { kind: parsed.data.kind, reason: parsed.data.reason }, { bugId: ticket.id });
    const humanApproval = await getHumanApprovalSummary(prisma, { kind: "issue", id: ticket.id });
    return NextResponse.json({ issueId: ticket.id, humanApproval });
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
