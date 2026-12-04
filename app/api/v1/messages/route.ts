import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { agentIssueRequest, issueJson } from "@/lib/agent-api/issues";
import { agentMessageSchema, listAgentMessages, postAgentMessage } from "@/lib/messages";

export const runtime = "nodejs";

const LIST_PARAMS: ReadonlySet<string> = new Set(["threadId", "after", "unread", "limit"]);

/**
 * GET /api/v1/messages?threadId=&after=&unread=1&limit=
 *
 * The calling agent's messages (#messages): what its person wrote, what it wrote,
 * and Ziki's entries (work started and ended, claim warnings, offers, replies,
 * mentions, alerts). Its default thread comes first, then its sessions; each
 * thread oldest first. Every message carries its `threadId` and `threadTitle`.
 *
 * - `threadId` — one thread only.
 * - `after`    — a message id: only what came after it.
 * - `unread`   — `1` for what people and Ziki wrote since the agent last marked its messages read.
 * - `limit`    — 1–200, default 50.
 *
 * Response: `{ messages, unread }`. Charged as a read.
 */
export async function GET(request: NextRequest) {
  return agentIssueRequest(request, "messages.list", "read", null, async (agent) => {
    const params = request.nextUrl.searchParams;
    const unknown = [...new Set(params.keys())].filter((key) => !LIST_PARAMS.has(key));
    if (unknown.length > 0) {
      return NextResponse.json(
        { error: `Unknown query parameter${unknown.length > 1 ? "s" : ""} ${unknown.join(", ")}. Messages take threadId, after, unread and limit.` },
        { status: 400 },
      );
    }
    const unreadRaw = params.get("unread");
    if (unreadRaw !== null && !["0", "1", "true", "false"].includes(unreadRaw)) {
      return NextResponse.json({ error: "unread must be 1 or 0." }, { status: 400 });
    }
    const limitRaw = params.get("limit");
    const limit = limitRaw === null ? undefined : Number(limitRaw);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 200)) {
      return NextResponse.json({ error: "limit must be a whole number from 1 to 200." }, { status: 400 });
    }
    const messages = await listAgentMessages(agent.agentId, {
      threadId: params.get("threadId") || undefined,
      after: params.get("after") || undefined,
      unread: unreadRaw === "1" || unreadRaw === "true",
      limit,
    });
    if (!messages) return NextResponse.json({ error: "not_found", message: "No thread or message with that id is yours." }, { status: 404 });
    return NextResponse.json({ messages, unread: messages.filter((message) => !message.read).length });
  });
}

/**
 * POST /api/v1/messages  `{ "body": "...", "threadId"?: "...", "bugId"?: "..." }`
 *
 * The calling agent writes to its person (#messages), in its default thread unless
 * it names one of its sessions. Only on critical need: a decision only the person
 * can make, being blocked, credentials, a destructive step. Never progress
 * reports, greetings or confirmations. Response: `201 { message }`.
 */
export async function POST(request: NextRequest) {
  return agentIssueRequest(request, "messages.post", "read", null, async (agent) => {
    const input = agentMessageSchema.parse(await issueJson(request));
    const result = await postAgentMessage(agent, input);
    if (!result.ok) return NextResponse.json({ error: result.error, message: result.message }, { status: result.status });
    return NextResponse.json({ message: result.message }, { status: 201 });
  }, { budget: "write" });
}

const apiMethodNotAllowed = createMethodNotAllowed(["GET", "HEAD", "POST", "OPTIONS"]);
const apiOptions = createOptions(["GET", "HEAD", "POST", "OPTIONS"]);
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = apiOptions;
