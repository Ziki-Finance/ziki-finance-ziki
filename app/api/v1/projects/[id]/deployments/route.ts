import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { reportBulkDeployment } from "@/lib/agent-api/deployment";

export const runtime = "nodejs";

/**
 * POST /api/v1/projects/{id}/deployments — report one deployment for every issue it contains (#789):
 *
 *   { "environment": "prod",                    // dev | staging | prod
 *     "note": "ziki.dev serves commit 5e717ff",  // what you checked
 *     "issues": ["812", "814"] }                 // numbers or ids, up to 100
 *
 * Each issue gets the report `POST /issues/{id}/deployment` would give it. 200
 * `{ environment, reported: [...], skipped: [{ issue, error, message }] }`; an issue that isn't Live is skipped.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await context.params;
  return agentIssueRequest(request, "projects.deployments", "working", null, async (agent) => {
    const scope = await issueProject(agent, new URLSearchParams({ projectId }));
    return NextResponse.json(await reportBulkDeployment(agent, scope, await issueJson(request)));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["POST", "OPTIONS"]);
