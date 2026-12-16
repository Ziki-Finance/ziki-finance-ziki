import { Prisma } from "@prisma/client";
import { z } from "zod";
import { IssueApiError } from "@/lib/agent-api/errors";
import { hashCreateRequest, IDEMPOTENCY_WINDOW_MS, parseIdempotencyKey } from "@/lib/agent-api/create-policy";
import type { CallFile } from "@/lib/call-files";
import { budgetJson, llmBudgetExhaustedMessage, llmUpgradeUrl } from "@/lib/llm-budget";
import { applySplitPlan, loadSplitContext, splitMarketingRequest } from "@/lib/marketing/request-split";
import { MARKETING_REQUEST_MAX } from "@/lib/marketing/request-split-shared";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";

/**
 * #marketing-request-split for agents: `POST /api/v1/projects/{id}/marketing/requests`. The same split as the
 * Marketing box: Ziki's LLM turns the request into assets and the tasks on them, and they are made at once. Charged to
 * the organisation's daily allowance (#llm-budget). Agents never split requests themselves; Ziki does.
 */

export const AGENT_REQUEST_WHERE = "marketing.agent-request-split";

/** Requests one person may send in an hour: shared with the Marketing box, so an agent can't add to its owner's. */
const REQUEST_RATE_LIMIT = { max: 60, windowMs: 60 * 60 * 1000 };
/** A held key with nothing saved this long is a request that died: let it go. */
const HELD_KEY_STALE_MS = 5 * 60_000;

export const agentMarketingRequestSchema = z
  .object({
    text: z.string().trim().min(3).max(MARKETING_REQUEST_MAX),
    /** The request is about one asset, as on its page: every task goes on it, or into it when it is a folder. */
    assetId: z.string().trim().min(1).max(191).optional(),
  })
  .strict();

export type AgentMarketingRequest = z.infer<typeof agentMarketingRequestSchema>;

export type AgentRequestActor = {
  agentId: string;
  organisationId: string;
  ownerId: string;
};

export type AgentRequestResult = { status: 200 | 201; body: Record<string, unknown> };

function refuse(status: number, error: string, message: string, extra: Record<string, unknown> = {}): never {
  throw new IssueApiError(status, message, { error, message, ...extra });
}

/** The body, checked; a refusal names the field. */
export function parseAgentMarketingRequest(body: unknown): AgentMarketingRequest {
  const parsed = agentMarketingRequestSchema.safeParse(body);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".") || undefined;
  const message = issue?.code === "unrecognized_keys"
    ? `Unknown field: ${(issue as { keys?: string[] }).keys?.join(", ")}. Send text and, optionally, assetId.`
    : field === "text"
      ? `text is the request, 3 to ${MARKETING_REQUEST_MAX} characters.`
      : issue?.message ?? "Send a valid request.";
  refuse(422, "invalid_request", message, field ? { field } : {});
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * The saved answer for this key, or a refusal. Same key and body: the first answer (no second split, no second
 * charge). Same key, other body: 409. Still running: 409, retry shortly.
 */
async function earlierAnswer(agentId: string, key: string, requestHash: string, now: Date): Promise<Record<string, unknown> | null> {
  const existing = await prisma.idempotencyKey.findUnique({
    where: { agentId_key: { agentId, key } },
    select: { id: true, requestHash: true, response: true, createdAt: true },
  });
  if (!existing) return null;
  if (existing.createdAt.getTime() <= now.getTime() - IDEMPOTENCY_WINDOW_MS) {
    await prisma.idempotencyKey.deleteMany({ where: { id: existing.id } });
    return null;
  }
  if (existing.requestHash !== requestHash) {
    refuse(409, "idempotency_conflict", "This Idempotency-Key was already used with a different request body.");
  }
  if (existing.response && typeof existing.response === "object") return existing.response as Record<string, unknown>;
  if (existing.createdAt.getTime() <= now.getTime() - HELD_KEY_STALE_MS) {
    await prisma.idempotencyKey.deleteMany({ where: { id: existing.id, response: { equals: Prisma.DbNull } } });
    return null;
  }
  refuse(409, "idempotency_conflict", "A request with this Idempotency-Key is still running. Retry it shortly: a failed one never holds its key.");
}

/**
 * Split an agent's marketing request and make what it says, for the agent's owner. `requestedAt` is when the agent
 * asked (docs/ai.md, rule 3).
 */
export async function sendAgentMarketingRequest(
  agent: AgentRequestActor,
  project: { id: string; slug: string },
  input: AgentMarketingRequest,
  options: { idempotencyKey: string | null; files?: readonly CallFile[]; requestedAt: Date },
): Promise<AgentRequestResult> {
  const files = options.files ?? [];
  if (!options.idempotencyKey?.trim()) {
    refuse(400, "missing_idempotency_key", "Send an Idempotency-Key header so a retry can't split the request twice.");
  }
  const key = parseIdempotencyKey(options.idempotencyKey);
  if (!key) refuse(400, "invalid_idempotency_key", "Idempotency-Key must be 1–255 visible ASCII characters, such as a UUID.");

  const requestHash = hashCreateRequest({
    route: "marketing.requests",
    projectId: project.id,
    text: input.text,
    assetId: input.assetId ?? null,
    ...(files.length ? { files: files.map((file) => file.digest).sort() } : {}),
  });
  const now = options.requestedAt;
  const earlier = await earlierAnswer(agent.agentId, key, requestHash, now);
  if (earlier) return { status: 200, body: { ...earlier, replayed: true } };

  const row = await prisma.project.findFirst({
    where: { id: project.id, organisationId: agent.organisationId },
    select: { name: true, siteUrl: true, marketingUrl: true, organisation: { select: { slug: true } } },
  });
  if (!row) refuse(404, "not_found", "Project not found.");
  // The marketing site (#marketing-url), else the app's own address, as in the Marketing box.
  const site = row.marketingUrl ?? row.siteUrl;
  if (!site) refuse(422, "no_website", "Add the project's website first: the split needs the site it is about.");

  const focus = input.assetId
    ? await prisma.marketingAsset.findFirst({
        where: { id: input.assetId, organisationId: agent.organisationId },
        select: { id: true, name: true, typeId: true, isFolder: true, completion: true },
      })
    : null;
  if (input.assetId && !focus) refuse(422, "invalid_asset", "No such asset in this organisation.", { field: "assetId" });

  const owner = await prisma.user.findUnique({ where: { id: agent.ownerId }, select: { id: true, name: true } });
  if (!owner) refuse(422, "invalid_owner", "The agent's owner is gone.");

  const split = await loadSplitContext({ organisationId: agent.organisationId, projectId: project.id, projectName: row.name, siteUrl: site, focus });
  if (!split.types.length) {
    refuse(422, "no_marketing_types", "This organisation has no marketing types yet. An owner or admin can add them in Marketing settings.");
  }

  const limit = checkRateLimit(`marketing-request:${agent.ownerId}`, REQUEST_RATE_LIMIT);
  if (!limit.allowed) refuse(429, "rate_limited", RATE_LIMIT_MESSAGE);

  // Hold the key before the paid call, so a concurrent retry waits instead of paying twice.
  let heldId: string;
  try {
    await prisma.idempotencyKey.deleteMany({
      where: { agentId: agent.agentId, key, createdAt: { lte: new Date(now.getTime() - IDEMPOTENCY_WINDOW_MS) } },
    });
    heldId = (await prisma.idempotencyKey.create({ data: { agentId: agent.agentId, key, requestHash, createdAt: now }, select: { id: true } })).id;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const winner = await earlierAnswer(agent.agentId, key, requestHash, now);
    if (winner) return { status: 200, body: { ...winner, replayed: true } };
    refuse(409, "idempotency_conflict", "A request with this Idempotency-Key is still running. Retry it shortly.");
  }
  const letGo = () => prisma.idempotencyKey.deleteMany({ where: { id: heldId, response: { equals: Prisma.DbNull } } }).catch(() => undefined);

  try {
    const outcome = await splitMarketingRequest(
      [{ role: "user", content: input.text }],
      split,
      { organisationId: agent.organisationId, userId: agent.ownerId, agentId: agent.agentId },
      { where: AGENT_REQUEST_WHERE, requestedAt: options.requestedAt },
    );
    if (outcome.status === "budget_exhausted") {
      refuse(402, "llm_budget_exhausted", llmBudgetExhaustedMessage(), {
        upgradeUrl: llmUpgradeUrl(row.organisation.slug),
        budget: budgetJson(outcome.budget),
      });
    }
    if (outcome.status === "unavailable") {
      refuse(503, "llm_unavailable", "Ziki's LLM isn't available on this server right now, so nothing was made.");
    }
    if (outcome.status === "failed") {
      refuse(502, "llm_split_failed", "Ziki's LLM couldn't work out what to make of that, so nothing was made. Retry, or put it another way.");
    }

    const made = await applySplitPlan(outcome.plan, split, { id: owner.id, name: owner.name ?? null }, files);
    const body = {
      reply: outcome.plan.reply,
      assets: made.assets.map((asset) => ({
        id: asset.id,
        slug: asset.slug,
        name: asset.name,
        type: asset.typeName,
        isFolder: asset.isFolder,
        folder: asset.folderName,
        created: asset.created,
      })),
      tickets: made.tickets.map((ticket) => ({ number: ticket.number, title: ticket.title, assetId: ticket.assetId, assetName: ticket.assetName })),
      budget: budgetJson(outcome.budget),
    };
    await prisma.idempotencyKey.update({ where: { id: heldId }, data: { response: body } });
    return { status: 201, body: { ...body, replayed: false } };
  } catch (error) {
    // A failed request never keeps its key (#1653): the agent retries with the same one.
    await letGo();
    throw error;
  }
}
