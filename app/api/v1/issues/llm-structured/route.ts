import { createMethodNotAllowed, createOptions } from "@/lib/agent-api/http-errors";
import type { NextRequest } from "next/server";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { createAgentTicket } from "@/lib/agent-api/file-ticket";

/**
 * Voice reports accept audio alone or with notes. They return a ticket immediately and queue the write-up.
 * Otherwise POST JSON (or multipart) as `POST /api/v1/issues`, but Ziki's LLM writes the title and description up as a
 * structured ticket before it is saved (#llm-budget). Each call is charged to the organisation's daily LLM allowance;
 * when that is used up it is `402 llm_budget_exhausted` and nothing is created. A marketing task, a security finding
 * or a body already in the standard headings is saved as sent, without a call. The response adds `llm`: what was
 * done, its token usage and cost, and the budget left today.
 */
export async function POST(request: NextRequest) {
  return agentIssueRequest(request, "issues.create_llm_structured", "working", null, (agent) =>
    createAgentTicket(agent, request, { llmStructured: true }),
  );
}

const apiMethodNotAllowed = createMethodNotAllowed(["POST", "OPTIONS"]);
export const GET = apiMethodNotAllowed;
export const HEAD = apiMethodNotAllowed;
export const PUT = apiMethodNotAllowed;
export const PATCH = apiMethodNotAllowed;
export const DELETE = apiMethodNotAllowed;
export const OPTIONS = createOptions(["POST", "OPTIONS"]);
