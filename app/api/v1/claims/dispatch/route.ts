import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { timingSafeEqual, createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { sweepClaims } from "@/lib/agent-api/claims";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { agentPlatformDisabledResponse } from "@/lib/agents/platform-gate";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/v1/claims/dispatch — scheduler only; agent keys are rejected (#524).
 *
 * Runs the claim sweep (#claims, `lib/agent-api/claims.ts` `sweepClaims`):
 * settles closed claim windows, moves claims along their clocks (the warning,
 * the reopening, the loss) and releases claims whose owner never answered
 * (#606), each with its event. Returns `{ settled, warned, reopened, expired,
 * released }`. The app runs the same sweep every minute (lib/cron/runner.ts);
 * this route lets an external cron run it too.
 */
export async function POST(request: NextRequest) {
  if (!isAgentPlatformEnabled()) return agentPlatformDisabledResponse();
  const secret = process.env.CLAIM_DISPATCH_SECRET;
  const headers = { "Cache-Control": "no-store" };
  if (!secret) return NextResponse.json({ error: "Claim sweep is not configured." }, { status: 503, headers });
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers });
  }
  try { return NextResponse.json(await sweepClaims(), { headers }); }
  catch { return NextResponse.json({ error: "Claim sweep unavailable; the next scheduled run will retry." }, { status: 503, headers }); }
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
const apiOptions = createOptions(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
