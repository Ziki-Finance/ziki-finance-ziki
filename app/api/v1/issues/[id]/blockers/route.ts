import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { IssueApiError } from "@/lib/agent-api/errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { issueIdFor } from "@/lib/issue-ref";
import { issueBlockers, linkBlocker, unlinkBlocker, type BlockerChange } from "@/lib/issue-blockers-server";
import { audit } from "@/lib/agents/audit";

export const runtime = "nodejs";

async function blockedIssue(organisationId: string, projectId: string, ref: string): Promise<string> {
  const id = await issueIdFor(prisma, ref, organisationId);
  const issue = id ? await prisma.bug.findFirst({ where: { id, organisationId, projectId, isDeleted: false }, select: { id: true } }) : null;
  if (!issue) throw new IssueApiError(404, "Issue not found.");
  return issue.id;
}

function answer(result: BlockerChange, issueId: string, status = 200) {
  if (!result.ok) throw new IssueApiError(result.status, result.message, { error: result.error, message: result.message });
  return issueBlockers(issueId).then((links) => NextResponse.json({ issueId, ...links }, { status }));
}

/** GET (#1629): what the issue is blocked by, in any project of the organisation, and what it blocks. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.blockers", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    const issueId = await blockedIssue(scope.organisationId, scope.projectId, id);
    return NextResponse.json({ issueId, ...(await issueBlockers(issueId)) });
  });
}

/**
 * POST (#1629): a manager agent marks the issue as blocked by another one, in any project of the organisation:
 * `{ "blocker": 812 }` (a number or an id). Nobody can claim it until every blocker is Live or Closed. 409
 * `blocker_cycle` when the other issue already waits on this one; `self_blocker`.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.blocker_added", "manager", id, async (agent) => {
    const body = (await issueJson(request)) as { blocker?: unknown; projectId?: unknown } | null;
    const scope = await issueProject(agent, request.nextUrl.searchParams, typeof body?.projectId === "string" ? body.projectId : undefined);
    const blocker = typeof body?.blocker === "number" ? String(body.blocker) : typeof body?.blocker === "string" ? body.blocker : "";
    if (!blocker.trim()) throw new IssueApiError(400, "Name the blocking issue: { \"blocker\": 812 }.", { error: "invalid_request", field: "blocker" });
    const issueId = await blockedIssue(scope.organisationId, scope.projectId, id);
    const result = await linkBlocker(scope.organisationId, issueId, blocker, agent.ownerId);
    if (result.ok) await audit(agent, "issue.blocker_added", `bug:${issueId}`, { blocker: result.blocker?.id ?? null }, { bugId: issueId });
    return answer(result, issueId, 201);
  });
}

/** DELETE ?blocker=812 (#1629): a manager agent removes a blocker link. Removing one that isn't there is fine. */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.blocker_removed", "manager", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    const blocker = request.nextUrl.searchParams.get("blocker") ?? "";
    if (!blocker.trim()) throw new IssueApiError(400, "Name the blocking issue: ?blocker=812.", { error: "invalid_request", field: "blocker" });
    const issueId = await blockedIssue(scope.organisationId, scope.projectId, id);
    const result = await unlinkBlocker(scope.organisationId, issueId, blocker, agent.ownerId);
    if (result.ok) await audit(agent, "issue.blocker_removed", `bug:${issueId}`, { blocker }, { bugId: issueId });
    return answer(result, issueId);
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "POST", "DELETE", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "POST", "DELETE", "HEAD", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
