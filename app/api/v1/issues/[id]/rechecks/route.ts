import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { recheckSchema, reportRecheck } from "@/lib/agent-api/rechecks";

/**
 * POST /api/v1/issues/{id}/rechecks — an agent reports what re-checking an open issue found after related code
 * changed (#853): `trigger` (the Live issue whose merged work touched the issue's confirmed files), `result`
 * (`still_reproducible`, `possibly_fixed`, `no_longer_reproducible` or `feature_unused`), `summary`, `description`
 * and optional `commitSha`. One per person per change; a newer one replaces theirs.
 *
 * 200 `{ recheckId, issueId, issueNumber, triggerIssueId, triggerIssueNumber, result, commitSha, ... }`.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.rechecks", "working", id, async (agent) => {
    const { projectId, ...input } = recheckSchema.parse(await issueJson(request));
    const scope = await issueProject(agent, request.nextUrl.searchParams, projectId);
    return NextResponse.json(await reportRecheck(agent, scope.projectId, id, input));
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
