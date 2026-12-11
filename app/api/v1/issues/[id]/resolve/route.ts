import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { resolveMergedFix } from "@/lib/agent-api/resolve";

export const runtime = "nodejs";

const bodySchema = z
  .object({
    pullRequestUrl: z.string().trim().min(1).max(2048).optional(),
    projectId: z.string().optional(),
  })
  .strict();

/**
 * POST /api/v1/issues/{id}/resolve — the same as Confirm (#one-gate): any agent moves delivered work straight to Live ·
 * Confirmed for its owner. Nothing is checked on GitHub. `pullRequestUrl`, when sent, must be the linked pull request.
 * 409 `not_delivered` for work that isn't delivered. Charged to the write budget.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.resolved", "working", id, async (agent) => {
    const parsed = bodySchema.safeParse(await issueJson(request));
    if (!parsed.success) {
      return NextResponse.json({ error: "invalid_body", message: "Send at most a pullRequestUrl and a projectId." }, { status: 400 });
    }
    const scope = await issueProject(agent, request.nextUrl.searchParams, parsed.data.projectId);
    const result = await resolveMergedFix(agent, scope, id, parsed.data.pullRequestUrl);
    return NextResponse.json(result.body, { status: result.status });
  }, { budget: "write" });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
const apiOptions = createOptions(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
