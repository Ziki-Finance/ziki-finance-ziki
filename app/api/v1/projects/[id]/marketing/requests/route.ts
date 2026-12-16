import { NextResponse, type NextRequest } from "next/server";
import { agentCallBody } from "@/lib/agent-api/call-body";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { parseAgentMarketingRequest, sendAgentMarketingRequest } from "@/lib/marketing/agent-requests";
import { marketingTaskTypeProject } from "@/lib/marketing/task-types";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/projects/{id}/marketing/requests (#marketing-request-split): an agent sends a marketing request, as a
 * person types one in the Marketing box, and Ziki's LLM splits it into assets and the tasks on them, made at once for
 * the agent's owner. `{ text, assetId? }`, `Idempotency-Key` required; files (multipart) go on the first task.
 * Charged to the organisation's daily allowance: 402 llm_budget_exhausted when it is used up, and nothing is made.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  // When the agent asked (docs/ai.md, rule 3): taken once, here.
  const requestedAt = new Date();
  const { id } = await context.params;
  return agentIssueRequest(request, "marketing.requests.create", "working", id, async (agent) => {
    const project = await marketingTaskTypeProject(agent.organisationId, id);
    const { body, files } = await agentCallBody(agent, request, "marketing.requests");
    const input = parseAgentMarketingRequest(body);
    const result = await sendAgentMarketingRequest(agent, project, input, {
      idempotencyKey: request.headers.get("Idempotency-Key"),
      files,
      requestedAt,
    });
    return NextResponse.json(result.body, {
      status: result.status,
      headers: result.status === 200 ? { "Idempotent-Replayed": "true" } : undefined,
    });
  });
}

const ALLOWED = ["POST", "OPTIONS"] as const;
const methodNotAllowed = createMethodNotAllowed(ALLOWED);
export const GET = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const OPTIONS = createOptions(ALLOWED);
