import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { IssueApiError } from "@/lib/agent-api/errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { issueIdFor } from "@/lib/issue-ref";
import { parseGrouping, setGrouping, setParent, ticketFamily, type ParentChange } from "@/lib/ticket-parents";
import { audit } from "@/lib/agents/audit";

export const runtime = "nodejs";

async function ticketIn(organisationId: string, projectId: string, ref: string): Promise<{ id: string; grouping: string | null }> {
  const id = await issueIdFor(prisma, ref, organisationId);
  const issue = id ? await prisma.bug.findFirst({ where: { id, organisationId, projectId, isDeleted: false }, select: { id: true, grouping: true } }) : null;
  if (!issue) throw new IssueApiError(404, "Issue not found.");
  return issue;
}

function check(result: ParentChange): void {
  if (!result.ok) throw new IssueApiError(result.status, result.message, { error: result.error, message: result.message });
}

async function family(issueId: string) {
  const bug = await prisma.bug.findUnique({ where: { id: issueId }, select: { grouping: true } });
  const { ancestors, children, progress } = await ticketFamily(issueId);
  return { issueId, grouping: bug?.grouping ?? null, parent: ancestors.at(-1) ?? null, ancestors, children, progress };
}

/**
 * GET (#1501): the ticket's place in its family: `parent`, every ancestor from the top down (`ancestors`), the
 * tickets directly under it (`children`, each with its own `childCount`), `progress` (how many children are Live),
 * and its `grouping` ("feature", "epic" or null).
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.parent", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    const issue = await ticketIn(scope.organisationId, scope.projectId, id);
    return NextResponse.json(await family(issue.id));
  });
}

/**
 * POST (#1501): put the ticket under another ticket of the organisation, in any project, and/or name it a Feature or
 * an Epic. Body `{ "parent": 812 | "#812" | "<id>" | null, "grouping": "feature" | "epic" | "none" }`, either field
 * alone. `parent: null` takes it out from under its parent. Nesting has no limit; 409 `parent_cycle` when the parent
 * named is this ticket or sits under it.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.parent_changed", "working", id, async (agent) => {
    const body = (await issueJson(request)) as { parent?: unknown; grouping?: unknown; projectId?: unknown } | null;
    const scope = await issueProject(agent, request.nextUrl.searchParams, typeof body?.projectId === "string" ? body.projectId : undefined);
    const hasParent = Boolean(body && "parent" in body);
    const parent = body?.parent === null || body?.parent === "" || body?.parent === "none"
      ? null
      : typeof body?.parent === "number" ? String(body.parent) : typeof body?.parent === "string" ? body.parent : undefined;
    const grouping = parseGrouping(body?.grouping);
    if (grouping === "invalid") throw new IssueApiError(400, "grouping is \"feature\", \"epic\" or \"none\".", { error: "invalid_request", field: "grouping" });
    if ((!hasParent || parent === undefined) && grouping === undefined) {
      throw new IssueApiError(400, "Send a parent ({ \"parent\": 812 }, or null to take it out) and/or a grouping.", { error: "invalid_request", field: "parent" });
    }
    const issue = await ticketIn(scope.organisationId, scope.projectId, id);
    if (hasParent && parent !== undefined) {
      const result = await setParent(scope.organisationId, issue.id, parent, agent.ownerId);
      check(result);
      await audit(agent, "issue.parent_changed", `bug:${issue.id}`, { parent: result.ok ? result.parent?.id ?? null : null }, { bugId: issue.id });
    }
    if (grouping !== undefined) {
      check(await setGrouping(scope.organisationId, issue.id, grouping, agent.ownerId));
      await audit(agent, "issue.grouping_changed", `bug:${issue.id}`, { grouping }, { bugId: issue.id });
    }
    return NextResponse.json(await family(issue.id));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "POST", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "POST", "HEAD", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
