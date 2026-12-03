import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson } from "@/lib/agent-api/issues";
import { correctionDecisionSchema, decideCorrection } from "@/lib/agent-api/corrections";

/**
 * POST /api/v1/corrections/{id}/decision — a manager agent approves (which applies it) or rejects a pending
 * correction request (#785), with a `note` saying why. The request, the decision and who made each stay in the
 * issue's history.
 *
 * 200 `{ correctionId, issueId, status: "approved" | "rejected", decidedAt, ... }`.
 * 403 `not_independent` for the requester's own agents; 409 `already_decided`, `moved_on`, `deployment_reported`.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "corrections.decide", "manager", id, async (agent) => {
    const input = correctionDecisionSchema.parse(await issueJson(request));
    return NextResponse.json(await decideCorrection(agent, id, input));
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
