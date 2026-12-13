import { NextResponse, type NextRequest } from "next/server";
import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { agentIssueRequest, issueJson, issueProject } from "@/lib/agent-api/issues";
import { prisma } from "@/lib/prisma";
import { parseIssueRef } from "@/lib/issue-ref";
import { handMoveBodySchema, moveIssueByHand } from "@/lib/issue-hand-move";
import { movesForAgent, OWNER_NOTE_MAX } from "@/lib/owner-moves";
import { hasLevel } from "@/lib/agents/levels";

export const runtime = "nodejs";

const bodySchema = handMoveBodySchema;

/**
 * POST /api/v1/issues/{id}/status (#manager-status) — an agent moves an issue by hand (any agent may Confirm delivered
 * work, #one-gate; the other moves are a manager or merger agent's), as an
 * organisation's owner can from the Status chip (#owner-control): one of the moves listed for where the issue is now
 * (`lib/owner-moves.ts`), with a `note` (required to close). Back to Open or Closed stops whoever holds it. A move not listed from the current step answers 409 `move_not_available` with
 * the `allowed` substatuses. Closing takes an optional `closeReason` (not planned by default). Charged to the write budget.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentIssueRequest(request, "issue.status_moved", "working", id, async (agent) => {
    const parsed = bodySchema.safeParse(await issueJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "invalid_body", message: `Send the substatus to move it to, and a note (at most ${OWNER_NOTE_MAX} characters; required to close), and optionally closeReason (superseded, not_reproducible, already_implemented or not_planned) when closing.` },
        { status: 400 },
      );
    }
    const scope = await issueProject(agent, request.nextUrl.searchParams, parsed.data.projectId);
    const ref = parseIssueRef(id);
    const bug = await prisma.bug.findFirst({
      where: { ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }), organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false },
      select: { id: true, substatus: true },
    });
    if (!bug) return NextResponse.json({ error: "not_found", message: "Issue not found." }, { status: 404 });
    // #one-gate: any agent may Confirm delivered work (a move forward); the other hand moves stay a manager's.
    const moves = movesForAgent(bug.substatus);
    const confirms = moves.some((move) => move.to === parsed.data.substatus && move.confirmsWork);
    if (!confirms && !hasLevel(agent.level, "manager")) {
      return NextResponse.json({ error: "insufficient_level", message: "Only a manager or merger agent can move an issue by hand, other than confirming delivered work." }, { status: 403 });
    }
    const result = await moveIssueByHand({ userId: agent.ownerId, name: null, agent: { id: agent.agentId, name: agent.name } }, bug.id, parsed.data.substatus, parsed.data.note ?? "", parsed.data.closeReason);
    if (!result.ok) {
      const allowed = moves.map((move) => move.to);
      return NextResponse.json({ error: result.error, message: result.message, ...(result.error === "move_not_available" ? { allowed } : {}) }, { status: result.status });
    }
    return NextResponse.json({ issueId: bug.id, from: result.from, to: result.to, ...(result.sendBack ? { sendBack: result.sendBack } : {}) });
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
