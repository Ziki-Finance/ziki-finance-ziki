import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { IssueApiError } from "@/lib/agent-api/errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { issueIdFor } from "@/lib/issue-ref";
import { z } from "zod";
import { agentAccess } from "@/lib/category-access";
import { changeFamily, familyVisibility, ticketFamily } from "@/lib/ticket-parents";
import { audit } from "@/lib/agents/audit";

export const runtime = "nodejs";

async function ticketIn(organisationId: string, projectId: string, ref: string): Promise<{ id: string; grouping: string | null }> {
  const id = await issueIdFor(prisma, ref, organisationId);
  const issue = id ? await prisma.bug.findFirst({ where: { id, organisationId, projectId, isDeleted: false }, select: { id: true, grouping: true } }) : null;
  if (!issue) throw new IssueApiError(404, "Issue not found.");
  return issue;
}

const changeSchema = z.object({
  projectId: z.string().optional(),
  parent: z.union([z.number().int().positive().max(999999999), z.string().trim().min(1).max(191)]).nullable().optional(),
  grouping: z.enum(["feature", "epic", "none"]).nullable().optional(),
}).strict().refine(value => value.parent !== undefined || value.grouping !== undefined, {
  message: "Provide a parent or grouping.", path: ["parent"],
});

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
    return NextResponse.json(await ticketFamily(issue.id, familyVisibility(scope.organisationId, (await agentAccess(agent)).viewer, agent.agentId)));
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
    const body = changeSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, body.projectId);
    const issue = await ticketIn(scope.organisationId, scope.projectId, id);
    const visible = familyVisibility(scope.organisationId, (await agentAccess(agent)).viewer, agent.agentId);
    const parent = typeof body.parent === "number" ? String(body.parent) : body.parent === "none" ? null : body.parent;
    const grouping = body.grouping === "none" ? null : body.grouping;
    const result = await changeFamily(scope.organisationId, issue.id, agent.ownerId, visible, { parent, grouping });
    if (!result.ok) throw new IssueApiError(result.status, result.message, { error: result.error, message: result.message });
    if (parent !== undefined) {
      await audit(agent, "issue.parent_changed", `bug:${issue.id}`, { parent: result.parentId }, { bugId: issue.id });
    }
    if (grouping !== undefined) {
      await audit(agent, "issue.grouping_changed", `bug:${issue.id}`, { grouping }, { bugId: issue.id });
    }
    return NextResponse.json(await ticketFamily(issue.id, visible));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "POST", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "POST", "HEAD", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
