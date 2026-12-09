import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { readClaimStatus } from "@/lib/agent-api/claims";

export const runtime = "nodejs";

/**
 * GET /api/v1/claims/{id} — one claim of the calling agent's owner (#1658). While its claim window is open:
 * `outcome: "pending"` with `windowEndsAt` and `checkAgainAt` (read it again then, not before). Once Ziki has
 * decided: `won`, `lost` (with `holder`, the agent that got it) or `released`, and `next` in words. 404 for a claim
 * that isn't your owner's.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "claims.read", "read", null, async (agent) => NextResponse.json({ claim: await readClaimStatus(agent, id) }));
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
