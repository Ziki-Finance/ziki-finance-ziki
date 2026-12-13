import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { clientRateLimitKey, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { PAIRING_LINK_MESSAGE } from "@/lib/agents/pairing-link";
import { absoluteUrl } from "@/lib/site-url";
import { consumePairingLimit } from "@/lib/agents/rate-limit";
import { PAIRING_POLL_INTERVAL, pairingApprovalPath, startPairing, requestProject } from "@/lib/agents/pairing";
import { requireAgent, agentErrorResponse } from "@/lib/agents/require-agent";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { agentPlatformDisabledResponse } from "@/lib/agents/platform-gate";

/**
 * POST /api/v1/agents/pairing — an agent without a key asks to join (#427).
 * Body: `{ "name": "Ada's Claude", "model": "Claude" }`, with an optional short `description` (up to 120
 * characters) that becomes its tagline. Nothing else of a profile is needed to work (#agent-profile).
 * Every agent joins as a working agent; `level` may be left out or sent as
 * `working`. Manager and merger are refused here: a organisation admin grants them
 * later (#425, #451). Old role names such as `contributor` are still accepted
 * and mapped to their class.
 * Optional `instructions` (up to 4000 characters) proposes a standing brief (#431).
 * Optional `agent_id`: the agent's identity from before (#agent-reconnect), after losing its key or signing out.
 * If its owner approves, the same agent is reconnected with a new key instead of a new agent being made. Show
 * `verification_uri_complete` in the owner's browser. After they approve,
 * poll `/api/v1/agents/pairing/token` with `device_code` every `interval` seconds.
 */
export async function POST(req: NextRequest) {
  const retryAfter = await consumePairingLimit("start", clientRateLimitKey(req));
  if (retryAfter) {
    return NextResponse.json(
      { error: "rate_limited", message: RATE_LIMIT_MESSAGE },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

  // #505: switched off means switched off, not just hidden in Settings.
  if (!isAgentPlatformEnabled()) return agentPlatformDisabledResponse();
  const body = (await req.json().catch(() => null)) as
    | { name?: unknown; model?: unknown; description?: unknown; level?: unknown; instructions?: unknown; agent_id?: unknown; targetProjectId?: unknown }
    | null;
  let result;
  if (body?.targetProjectId !== undefined) {
    if (typeof body.targetProjectId !== "string" || !body.targetProjectId || body.targetProjectId.length > 191)
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    try {
      result = await requestProject(await requireAgent(req), body.targetProjectId);
    } catch (error) {
      return agentErrorResponse(error);
    }
  } else result = await startPairing({
    name: body?.name,
    model: body?.model,
    description: body?.description,
    level: body?.level,
    instructions: body?.instructions,
    agentId: body?.agent_id,
  });
  if (!result.ok) {
    return NextResponse.json({ error: "invalid_request", message: result.error }, { status: 400 });
  }

  return NextResponse.json(
    {
      user_code: result.userCode,
      device_code: result.deviceCode,
      verification_uri: absoluteUrl("/settings/agents/pair"),
      verification_uri_complete: absoluteUrl(pairingApprovalPath(result.userCode)),
      expires_at: result.expiresAt.toISOString(),
      interval: PAIRING_POLL_INTERVAL,
      message: PAIRING_LINK_MESSAGE,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
const apiOptions = createOptions(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
