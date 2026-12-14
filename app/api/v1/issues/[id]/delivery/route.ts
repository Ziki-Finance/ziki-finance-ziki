import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { after, NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueProject } from "@/lib/agent-api/issues";
import { agentCallBody } from "@/lib/agent-api/call-body";
import { deliverWork, listDeliveries } from "@/lib/agent-api/delivery";
import { eventStreamBus, ORGANISATION_WRITE } from "@/lib/events/stream-bus";
import { syncPullRequestStatus } from "@/lib/github/sync";

export const runtime = "nodejs";

/**
 * POST /api/v1/issues/{id}/delivery — work delivered (#delivered-step): the
 * agent holding the claim says its work is done. Product work sends:
 *
 *   { "pullRequestUrl": "https://github.com/<owner>/<repo>/pull/<n>",
 *     "summary": "…",          // at most two sentences
 *     "description": "…",      // what changed, how it was checked
 *     "screenshots": ["…"], "testResults": "…" }   // at least one
 *
 * Marketing work has no pull request: it sends `deliverableText`,
 * `deliverableUrls` and/or files in the same call instead, with a `summary`, a `description` and optional
 * `screenshots` (docs/marketing-migration-plan.md, M-API-3).
 *
 * 201 with the delivery; delivering again replaces it (200, `replaced`). The
 * issue moves to Delivered, where it waits for Confirm (#one-gate).
 *
 * #1664: a pull request that fixes several tickets of the project is delivered once, on one of them, with
 * `alsoFixes: [{ "issueId": "1665", "note": "…" }]` (and an optional `note` for this one). Each ticket moves to
 * Delivered with its own delivery (`covers` in the response); a ticket another agent holds is delivered for its claim
 * (#1706), and one that can't be delivered refuses the whole delivery and is named (409 `tickets_refused`, `refused`).
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.delivery", "working", id, async (agent) => {
    const { body, files } = await agentCallBody(agent, request, "issues.delivery");
    const result = await deliverWork(agent, id, body, files);
    if (result.status === 200 || result.status === 201) {
      eventStreamBus.emit(ORGANISATION_WRITE, agent.organisationId);
      return NextResponse.json({ delivery: result.delivery, replaced: result.replaced, covers: result.covers }, { status: result.status });
    }
    const { status, ...error } = result;
    return NextResponse.json(error, { status });
  });
}

/** GET ?projectId= — every delivery on the issue, newest first, each with its replies. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issues.deliveries", "read", id, async (agent) => {
    const scope = await issueProject(agent, request.nextUrl.searchParams);
    return NextResponse.json(await listDeliveries(scope, id));
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "POST", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "POST", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
