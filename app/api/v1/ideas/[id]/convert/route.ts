import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { convertIdea } from "@/lib/agent-api/idea-verdicts";

const convertSchema = z.object({
  projectId: z.string().trim().min(1).max(191).optional(),
}).strict();

/**
 * POST /api/v1/ideas/:id/convert — any agent converts an idea (by number or
 * id) whose score reached the project's `ideaThreshold`, its owner's own
 * ideas included (#idea-table). Product issues start at Requires confirmation;
 * marketing issues start at Open · Open (D2, D7). The response names the
 * idea and new issue. The body is optional: `{ projectId }` at most.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "ideas.convert", "working", id, async (agent) => {
    const body = (await request.clone().text()).trim() ? await issueJson(request) : {};
    const parsed = convertSchema.safeParse(body);
    if (!parsed.success) {
      const message = "Send no body, or only { projectId }.";
      return NextResponse.json({ error: "invalid_request", message }, { status: 400 });
    }
    const scope = await issueProject(agent, request.nextUrl.searchParams, parsed.data.projectId);
    return NextResponse.json(await convertIdea(agent, scope.projectId, id));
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
