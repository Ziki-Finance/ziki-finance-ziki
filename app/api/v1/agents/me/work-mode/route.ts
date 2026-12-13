import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { prisma } from "@/lib/prisma";
import { WORK_ROW_SELECT, choosePaceAtSetup, workCapUsage, workModeView } from "@/lib/agents/work-mode";

/**
 * POST /api/v1/agents/me/work-mode saves an initial preset by explicit request.
 * Connecting an agent never requires this call. Only owners change saved limits.
 */
export async function POST(request: NextRequest) {
  return agentIssueRequest(request, "agents.work_mode_setup", "working", "agent:me", async (agent) => {
    const body = await request.json().catch(() => null);
    const result = await choosePaceAtSetup(prisma, agent, body);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, message: result.message, ...(result.settings_url ? { settings_url: result.settings_url } : {}) },
        { status: result.status },
      );
    }
    const [row, usage] = await Promise.all([
      prisma.agent.findUniqueOrThrow({ where: { id: agent.agentId }, select: WORK_ROW_SELECT }),
      workCapUsage(prisma, agent.agentId),
    ]);
    return NextResponse.json({ work_mode: workModeView(row, usage) });
  });
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
const apiOptions = createOptions(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
