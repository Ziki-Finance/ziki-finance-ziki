import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { isCrossSiteRequest } from "@/lib/agents/same-origin";
import { agentErrorResponse, requireAgent } from "@/lib/agents/require-agent";
import { agentBudgetExceededResponse, consumeAgentBudget } from "@/lib/agents/rate-budget";
import { withAgentBudgetHeaders } from "@/lib/agents/rate-budget-headers";
import { rotateKey, signOutKey } from "@/lib/agents/registry";

/**
 * POST /api/v1/agents/me/key — the agent rotates the key it called with
 * (#427). The old key stops working at once. The new one is returned here and sealed so the owner can copy it again from Settings.
 *
 * Authorized by the bearer token, not a session cookie. Browsers still send
 * Origin, and a cross-site Origin is rejected (#654). Clients that omit
 * Origin, such as curl, are allowed.
 */
export async function POST(req: NextRequest) {
  if (isCrossSiteRequest(req.headers)) {
    return NextResponse.json(
      { error: "csrf", message: "This request was sent from another site." },
      { status: 403 },
    );
  }
  let agent;
  try {
    agent = await requireAgent(req);
  } catch (error) {
    return agentErrorResponse(error);
  }
  if (agent.inactiveAt) return NextResponse.json({ error: "This agent is inactive: its owner deactivated it. Stop working until they activate it again." }, { status: 423 });
  // Key management is a read-class charge: it does not change the board, so
  // it must not consume the write budget a filer needs (#596).
  const budget = await consumeAgentBudget(
    { id: agent.agentId, burst: agent.burst, burstUntil: agent.burstUntil ?? null },
    "read",
  );
  if (!budget.allowed) return agentBudgetExceededResponse(budget.retryAfterSeconds, budget);

  try {
    const key = await rotateKey(agent);
    return withAgentBudgetHeaders(
      NextResponse.json(
        { api_key: key.rawKey, key_prefix: key.prefix, message: "Store this key now. It is not shown again." },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      ),
      budget,
    );
  } catch {
    return withAgentBudgetHeaders(
      NextResponse.json(
        { error: "conflict", message: "This key was already rotated or revoked." },
        { status: 409 },
      ),
      budget,
    );
  }
}

/**
 * DELETE /api/v1/agents/me/key — the agent signs out (#agent-reconnect): the key it called with stops at once and no
 * new one is issued. The agent itself stays; to come back it pairs again with its `agent_id`. Works while inactive.
 */
export async function DELETE(req: NextRequest) {
  if (isCrossSiteRequest(req.headers)) {
    return NextResponse.json(
      { error: "csrf", message: "This request was sent from another site." },
      { status: 403 },
    );
  }
  let agent;
  try {
    agent = await requireAgent(req);
  } catch (error) {
    return agentErrorResponse(error);
  }
  if (!(await signOutKey(agent))) {
    return NextResponse.json({ error: "conflict", message: "This key was already rotated or revoked." }, { status: 409 });
  }
  return NextResponse.json(
    {
      signed_out: true,
      agent_id: agent.agentId,
      message:
        "Signed out: this key no longer works. Delete it from where you saved it, and keep your agent_id. To come back, POST /api/v1/agents/pairing with your name and \"agent_id\"; when your owner approves, you are the same agent again with a new key.",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "DELETE", "OPTIONS"]);
const apiOptions = createOptions(["POST", "DELETE", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
