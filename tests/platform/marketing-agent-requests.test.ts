import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/v1/projects/{id}/marketing/requests (#marketing-request-split): an agent's request is split by Ziki, as the
 * Marketing box does, charged to the organisation, made for the agent's owner, and replayed (never split twice) for
 * the same Idempotency-Key and body.
 */
const keyFindUnique = vi.hoisted(() => vi.fn());
const keyCreate = vi.hoisted(() => vi.fn());
const keyUpdate = vi.hoisted(() => vi.fn());
const keyDeleteMany = vi.hoisted(() => vi.fn());
const projectFindFirst = vi.hoisted(() => vi.fn());
const assetFindFirst = vi.hoisted(() => vi.fn());
const userFindUnique = vi.hoisted(() => vi.fn());
const loadSplitContext = vi.hoisted(() => vi.fn());
const splitMarketingRequest = vi.hoisted(() => vi.fn());
const applySplitPlan = vi.hoisted(() => vi.fn());
const checkRateLimit = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
  prisma: {
    idempotencyKey: { findUnique: keyFindUnique, create: keyCreate, update: keyUpdate, deleteMany: keyDeleteMany },
    project: { findFirst: projectFindFirst },
    marketingAsset: { findFirst: assetFindFirst },
    user: { findUnique: userFindUnique },
  },
}));
vi.mock("@/lib/marketing/request-split", () => ({ loadSplitContext, splitMarketingRequest, applySplitPlan }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit, RATE_LIMIT_MESSAGE: "Too many requests." }));
vi.mock("@/lib/llm-budget", () => ({
  budgetJson: (budget: { day: string }) => ({ day: budget.day, remainingUsd: 4.2 }),
  llmBudgetExhaustedMessage: () => "Allowance used up.",
  llmUpgradeUrl: (slug: string) => `https://ziki.dev/${slug}/plans`,
}));

import { parseAgentMarketingRequest, sendAgentMarketingRequest, AGENT_REQUEST_WHERE } from "@/lib/marketing/agent-requests";

const agent = { agentId: "agent-1", organisationId: "org-1", ownerId: "user-1" };
const project = { id: "project-1", slug: "ziki" };
const requestedAt = new Date("2026-12-16T10:00:00Z");
const budget = { day: "2026-12-16" };
const plan = { reply: "Added a task on the Home page.", assets: [], tasks: [] };
const made = {
  assets: [{ id: "asset-home", slug: "home-page", name: "Home page", typeName: "Pages", isFolder: false, folderName: null, created: false }],
  tickets: [{ number: 298, title: "Rewrite homepage hero", assetId: "asset-home", assetName: "Home page" }],
};

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { status: number; body?: Record<string, unknown> };
  }
  throw new Error("expected a refusal");
}

const send = (text = "Rewrite the homepage hero so more developers sign up", key: string | null = "key-1", assetId?: string) =>
  sendAgentMarketingRequest(agent, project, { text, ...(assetId ? { assetId } : {}) }, { idempotencyKey: key, requestedAt });

beforeEach(() => {
  vi.clearAllMocks();
  keyFindUnique.mockResolvedValue(null);
  keyCreate.mockResolvedValue({ id: "held-1" });
  keyUpdate.mockResolvedValue({});
  keyDeleteMany.mockResolvedValue({ count: 0 });
  projectFindFirst.mockResolvedValue({ name: "Ziki", siteUrl: "https://ziki.dev", marketingUrl: null, organisation: { slug: "ziki" } });
  assetFindFirst.mockResolvedValue(null);
  userFindUnique.mockResolvedValue({ id: "user-1", name: "Henry" });
  loadSplitContext.mockResolvedValue({ organisationId: "org-1", projectId: "project-1", types: [{ id: "type-pages", name: "Pages" }], assets: [] });
  splitMarketingRequest.mockResolvedValue({ status: "planned", plan, budget, usageId: "usage-1" });
  applySplitPlan.mockResolvedValue(made);
  checkRateLimit.mockReturnValue({ allowed: true });
});

describe("the request body", () => {
  it("takes text and an optional assetId", () => {
    expect(parseAgentMarketingRequest({ text: "  Add a contact page  ", assetId: "asset-1" })).toEqual({ text: "Add a contact page", assetId: "asset-1" });
  });

  it("refuses unknown fields, naming them", async () => {
    const error = await refusal(Promise.resolve().then(() => parseAgentMarketingRequest({ text: "Add a contact page", assets: [] })));
    expect(error.status).toBe(422);
    expect(error.body).toMatchObject({ error: "invalid_request" });
    expect(String(error.body?.message)).toContain("assets");
  });

  it("refuses text that is too short or missing", async () => {
    const error = await refusal(Promise.resolve().then(() => parseAgentMarketingRequest({ text: "hi" })));
    expect(error).toMatchObject({ status: 422, body: { error: "invalid_request", field: "text" } });
  });
});

describe("sending a request", () => {
  it("splits it as the Marketing box does, charged to the organisation, and makes it for the owner", async () => {
    const result = await send();
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({
      reply: plan.reply,
      replayed: false,
      assets: [{ id: "asset-home", name: "Home page", type: "Pages", isFolder: false, folder: null, created: false }],
      tickets: [{ number: 298, title: "Rewrite homepage hero", assetId: "asset-home", assetName: "Home page" }],
      budget: { day: "2026-12-16" },
    });
    expect(splitMarketingRequest).toHaveBeenCalledWith(
      [{ role: "user", content: "Rewrite the homepage hero so more developers sign up" }],
      expect.objectContaining({ organisationId: "org-1" }),
      { organisationId: "org-1", userId: "user-1", agentId: "agent-1" },
      { where: AGENT_REQUEST_WHERE, requestedAt },
    );
    expect(applySplitPlan).toHaveBeenCalledWith(plan, expect.anything(), { id: "user-1", name: "Henry" }, []);
    // The answer is saved on the held key, for a replay.
    expect(keyCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ agentId: "agent-1", key: "key-1", createdAt: requestedAt }) }));
    expect(keyUpdate).toHaveBeenCalledWith({ where: { id: "held-1" }, data: { response: expect.objectContaining({ reply: plan.reply }) } });
  });

  it("uses the marketing site when the project has one", async () => {
    projectFindFirst.mockResolvedValue({ name: "Ziki", siteUrl: "https://app.ziki.dev", marketingUrl: "https://ziki.dev", organisation: { slug: "ziki" } });
    await send();
    expect(loadSplitContext).toHaveBeenCalledWith(expect.objectContaining({ siteUrl: "https://ziki.dev", focus: null }));
  });

  it("keeps every task on the named asset", async () => {
    const focus = { id: "asset-about", name: "About Us", typeId: "type-pages", isFolder: false, completion: 41 };
    assetFindFirst.mockResolvedValue(focus);
    await send("Our about page is weak, make it stronger", "key-2", "asset-about");
    expect(assetFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "asset-about", organisationId: "org-1" } }));
    expect(loadSplitContext).toHaveBeenCalledWith(expect.objectContaining({ focus }));
  });

  it("refuses an asset of another organisation", async () => {
    const error = await refusal(send("Our about page is weak", "key-3", "asset-elsewhere"));
    expect(error).toMatchObject({ status: 422, body: { error: "invalid_asset", field: "assetId" } });
    expect(splitMarketingRequest).not.toHaveBeenCalled();
  });

  it("needs the project's website first", async () => {
    projectFindFirst.mockResolvedValue({ name: "Ziki", siteUrl: null, marketingUrl: null, organisation: { slug: "ziki" } });
    const error = await refusal(send());
    expect(error).toMatchObject({ status: 422, body: { error: "no_website" } });
    expect(splitMarketingRequest).not.toHaveBeenCalled();
  });

  it("needs a marketing type", async () => {
    loadSplitContext.mockResolvedValue({ organisationId: "org-1", projectId: "project-1", types: [], assets: [] });
    const error = await refusal(send());
    expect(error).toMatchObject({ status: 422, body: { error: "no_marketing_types" } });
  });

  it("shares the owner's hourly limit with the Marketing box", async () => {
    checkRateLimit.mockReturnValue({ allowed: false });
    const error = await refusal(send());
    expect(error).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(checkRateLimit).toHaveBeenCalledWith("marketing-request:user-1", expect.anything());
    expect(splitMarketingRequest).not.toHaveBeenCalled();
  });
});

describe("the daily allowance and failures", () => {
  it("makes nothing when the allowance is used up, and lets go of the key", async () => {
    splitMarketingRequest.mockResolvedValue({ status: "budget_exhausted", budget });
    const error = await refusal(send());
    expect(error).toMatchObject({ status: 402, body: { error: "llm_budget_exhausted", upgradeUrl: "https://ziki.dev/ziki/plans", budget: { day: "2026-12-16" } } });
    expect(applySplitPlan).not.toHaveBeenCalled();
    expect(keyDeleteMany).toHaveBeenCalledWith({ where: { id: "held-1", response: { equals: expect.anything() } } });
  });

  it("is a 502 when the LLM fails, and a 503 when there is none", async () => {
    splitMarketingRequest.mockResolvedValueOnce({ status: "failed" });
    expect(await refusal(send())).toMatchObject({ status: 502, body: { error: "llm_split_failed" } });
    splitMarketingRequest.mockResolvedValueOnce({ status: "unavailable" });
    expect(await refusal(send())).toMatchObject({ status: 503, body: { error: "llm_unavailable" } });
    expect(applySplitPlan).not.toHaveBeenCalled();
  });
});

describe("Idempotency-Key", () => {
  it("is required", async () => {
    expect(await refusal(send(undefined, null))).toMatchObject({ status: 400, body: { error: "missing_idempotency_key" } });
    expect(await refusal(send(undefined, "bad key with spaces"))).toMatchObject({ status: 400, body: { error: "invalid_idempotency_key" } });
  });

  it("replays the first answer for the same key and body, without a second split or charge", async () => {
    const first = await send();
    const saved = keyUpdate.mock.calls[0][0].data.response;
    const hash = keyCreate.mock.calls[0][0].data.requestHash;
    vi.clearAllMocks();
    keyFindUnique.mockResolvedValue({ id: "held-1", requestHash: hash, response: saved, createdAt: requestedAt });
    const again = await send();
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ ...first.body, replayed: true });
    expect(splitMarketingRequest).not.toHaveBeenCalled();
    expect(applySplitPlan).not.toHaveBeenCalled();
  });

  it("refuses the same key with another body", async () => {
    keyFindUnique.mockResolvedValue({ id: "held-1", requestHash: "another", response: {}, createdAt: requestedAt });
    expect(await refusal(send())).toMatchObject({ status: 409, body: { error: "idempotency_conflict" } });
    expect(splitMarketingRequest).not.toHaveBeenCalled();
  });

  it("asks to retry while the first request is still running", async () => {
    await send();
    const hash = keyCreate.mock.calls[0][0].data.requestHash;
    vi.clearAllMocks();
    keyFindUnique.mockResolvedValue({ id: "held-1", requestHash: hash, response: null, createdAt: requestedAt });
    expect(await refusal(send())).toMatchObject({ status: 409, body: { error: "idempotency_conflict" } });
    expect(splitMarketingRequest).not.toHaveBeenCalled();
  });
});
