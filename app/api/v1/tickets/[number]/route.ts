import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentAccess } from "@/lib/category-access";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { lookupTicket } from "@/lib/agent-api/lookups";

/**
 * GET /api/v1/tickets/{number} (#1627): what a ticket number names in the organisation, with no projectId: an issue,
 * or an idea (a converted idea resolves to the issue it became), its project and its address. Then use the issue or
 * idea routes with `id`.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ number: string }> }) {
  const { number } = await context.params;
  return agentIssueRequest(request, "tickets.lookup", "read", null, async (agent) => {
    return NextResponse.json({ ticket: await lookupTicket((await agentAccess(agent)).db, agent.organisationId, number) });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "OPTIONS"]);
export const POST = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
