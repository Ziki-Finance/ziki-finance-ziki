import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { transcribeRecording } from "@/lib/jobs/audio";
import { organisationPlan } from "@/lib/plans";

/**
 * #llm-budget: every LLM call is charged to its organisation's daily allowance, and nobody gets past it. The worst
 * case is reserved under a per-organisation lock before the call, so concurrent calls can't overspend; it settles at
 * the response's usage. Missing allowance or price fails closed. The allowance (free or paid) and the organisation
 * come from the server, never the request. Only super admins change prices and allowances.
 *
 * The database is an in-memory double whose reads yield between awaits, so concurrent requests really interleave,
 * and whose advisory lock really serialises transactions on the same key. Claude is mocked.
 */

type Row = Record<string, unknown>;
type UsageRow = {
  id: string; organisationId: string; day: Date; purpose: string; model: string; userId: string | null; agentId: string | null;
  bugId: string | null; status: "reserved" | "settled" | "released"; reservedMicroUsd: number; inputTokens: number; outputTokens: number;
  costMicroUsd: number; inputUsdPerMillion: Prisma.Decimal; outputUsdPerMillion: Prisma.Decimal; createdAt: Date; settledAt: Date | null;
  reportedCostUsd?: Prisma.Decimal | null;
};

const store = vi.hoisted(() => ({
  settings: null as null | { freeDailyMicroUsd: number | null; paidDailyMicroUsd: number | null },
  rates: new Map<string, { model: string; inputUsdPerMillion: Prisma.Decimal; outputUsdPerMillion: Prisma.Decimal }>(),
  usages: [] as unknown[],
  subs: [] as Array<{ organisationId: string; status: string; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean; members: number }>,
  memberships: [] as Array<{ organisationId: string; userId: string; role: "owner" | "admin" | "member" }>,
  projects: [] as Array<{ id: string; organisationId: string }>,
  keys: [] as Array<{ id: string; agentId: string; key: string; requestHash: string | null; bugId: string | null; createdAt: Date }>,
  bugs: [] as Array<Record<string, unknown>>,
  changes: [] as Array<Record<string, unknown>>,
  locks: new Map<string, Promise<void>>(),
  lockCalls: 0,
  seq: 0,
}));

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const nextId = (prefix: string) => `${prefix}${++store.seq}`;

function uniqueViolation(): Error {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
}

function dayMatches(value: Date, filter: unknown): boolean {
  if (filter instanceof Date) return value.getTime() === filter.getTime();
  if (filter && typeof filter === "object" && "gte" in filter) return value.getTime() >= (filter as { gte: Date }).gte.getTime();
  return true;
}

function usageMatches(row: UsageRow, where: Row = {}): boolean {
  for (const [key, filter] of Object.entries(where)) {
    const value = (row as unknown as Row)[key];
    if (key === "day") { if (!dayMatches(row.day, filter)) return false; continue; }
    if (filter && typeof filter === "object" && "not" in filter) { if (value === (filter as { not: unknown }).not) return false; continue; }
    if (filter && typeof filter === "object" && "in" in filter) { if (!(filter as { in: unknown[] }).in.includes(value)) return false; continue; }
    if (value !== filter) return false;
  }
  return true;
}

function sumOf(rows: UsageRow[]) {
  return {
    _count: { _all: rows.length },
    _sum: {
      reservedMicroUsd: rows.reduce((a, r) => a + r.reservedMicroUsd, 0),
      costMicroUsd: rows.reduce((a, r) => a + r.costMicroUsd, 0),
      inputTokens: rows.reduce((a, r) => a + r.inputTokens, 0),
      outputTokens: rows.reduce((a, r) => a + r.outputTokens, 0),
    },
  };
}

const usages = () => store.usages as UsageRow[];

function client(held: Array<() => void> | null) {
  const db = {
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (strings.join("?").includes("pg_advisory_xact_lock")) {
        if (!held) throw new Error("advisory lock taken outside a transaction");
        store.lockCalls++;
        const key = String(values[0]);
        while (store.locks.has(key)) await store.locks.get(key);
        let release!: () => void;
        store.locks.set(key, new Promise<void>((resolve) => { release = () => { store.locks.delete(key); resolve(); }; }));
        held.push(release);
      }
      return 0;
    },
    $queryRaw: async () => [],
    $transaction: async <T,>(run: (tx: unknown) => Promise<T>): Promise<T> => {
      const locks: Array<() => void> = [];
      try {
        return await run(client(locks));
      } finally {
        locks.forEach((release) => release());
      }
    },
    llmBudgetSettings: {
      findUnique: async () => { await tick(); return store.settings ? { ...store.settings } : null; },
      upsert: async ({ create, update }: { create: Row; update: Row }) => {
        store.settings = { ...(store.settings ?? { freeDailyMicroUsd: null, paidDailyMicroUsd: null }), ...(store.settings ? update : create) } as typeof store.settings;
        return store.settings;
      },
    },
    llmModelRate: {
      findUnique: async ({ where }: { where: { model: string } }) => { await tick(); return store.rates.get(where.model) ?? null; },
      upsert: async ({ where, create, update }: { where: { model: string }; create: Row; update: Row }) => {
        const before = store.rates.get(where.model);
        store.rates.set(where.model, { ...(before ?? create), ...(before ? update : {}), model: where.model } as never);
        return store.rates.get(where.model);
      },
    },
    llmBudgetChange: { create: async ({ data }: { data: Row }) => { store.changes.push(data); return data; } },
    llmUsage: {
      create: async ({ data }: { data: Row }) => {
        await tick();
        const row = { id: nextId("u"), userId: null, agentId: null, bugId: null, inputTokens: 0, outputTokens: 0, costMicroUsd: 0, createdAt: new Date(), settledAt: null, ...data } as UsageRow;
        usages().push(row);
        return { id: row.id };
      },
      findUnique: async ({ where }: { where: { id: string } }) => { await tick(); return usages().find((row) => row.id === where.id) ?? null; },
      findFirst: async ({ where }: { where: Row }) => usages().find((row) => usageMatches(row, where)) ?? null,
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        await tick();
        const rows = usages().filter((row) => usageMatches(row, where));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
      groupBy: async ({ by, where }: { by: string[]; where: Row }) => {
        await tick();
        const groups = new Map<unknown, UsageRow[]>();
        for (const row of usages().filter((r) => usageMatches(r, where))) {
          const key = (row as unknown as Row)[by[0]];
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups].map(([key, rows]) => ({ [by[0]]: key, ...sumOf(rows) }));
      },
      aggregate: async ({ where }: { where: Row }) => sumOf(usages().filter((row) => usageMatches(row, where))),
    },
    organisationSubscription: {
      findUnique: async ({ where }: { where: { organisationId: string } }) => {
        await tick();
        return store.subs.find((sub) => sub.organisationId === where.organisationId) ?? null;
      },
    },
    project: {
      findFirst: async ({ where }: { where: { id: string; organisationId?: string } }) =>
        store.projects.find((p) => p.id === where.id && (!where.organisationId || p.organisationId === where.organisationId)) ?? null,
    },
    membership: {
      count: async ({ where }: { where: { organisationId: string } }) => store.memberships.filter((m) => m.organisationId === where.organisationId).length,
      findUnique: async ({ where }: { where: { organisationId_userId: { organisationId: string; userId: string } } }) =>
        store.memberships.find((m) => m.organisationId === where.organisationId_userId.organisationId && m.userId === where.organisationId_userId.userId) ?? null,
    },
    idempotencyKey: {
      findUnique: async ({ where }: { where: { agentId_key: { agentId: string; key: string } } }) => {
        await tick();
        return store.keys.find((k) => k.agentId === where.agentId_key.agentId && k.key === where.agentId_key.key) ?? null;
      },
      deleteMany: async ({ where }: { where: Row }) => {
        const before = store.keys.length;
        store.keys = store.keys.filter((k) => !(
          ("id" in where ? k.id === where.id && k.bugId === null : k.agentId === where.agentId && k.key === where.key && k.createdAt <= (where.createdAt as { lte: Date }).lte)
        ));
        return { count: before - store.keys.length };
      },
      create: async ({ data }: { data: { agentId: string; key: string; requestHash: string; createdAt: Date } }) => {
        if (store.keys.some((k) => k.agentId === data.agentId && k.key === data.key)) throw uniqueViolation();
        const row = { id: nextId("k"), bugId: null, ...data };
        store.keys.push(row);
        return { id: row.id };
      },
      update: async ({ where, data }: { where: { id: string }; data: { bugId: string } }) => {
        const row = store.keys.find((k) => k.id === where.id);
        if (row) row.bugId = data.bugId;
        return row;
      },
    },
    bug: {
      create: async ({ data }: { data: Row }) => {
        const row = { id: nextId("bug"), number: store.bugs.length + 1, isDeleted: false, createdAt: new Date(), updatedAt: new Date(), ...data };
        store.bugs.push(row);
        return { id: row.id, number: row.number };
      },
      findMany: async () => [],
    },
    issueType: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [] },
    comment: { findMany: async () => [] },
    user: { findMany: async () => [] },
    agent: { findMany: async () => [] },
    organisation: {
      findMany: async () => [],
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => ({ slug: where.id }),
    },
  };
  return db;
}

const db = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/category-access", async (original) => (await import("@/tests/lib/every-category")).everyCategory(original));
vi.mock("@/lib/prisma", () => ({
  get prisma() { return db.current; },
}));

const claude = vi.hoisted(() => ({ parse: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error { status = 500; }
  class AuthenticationError extends APIError {}
  class RateLimitError extends APIError {}
  class Anthropic {
    static APIError = APIError;
    static AuthenticationError = AuthenticationError;
    static RateLimitError = RateLimitError;
    messages = { parse: claude.parse };
  }
  return { default: Anthropic };
});
vi.mock("@anthropic-ai/sdk/helpers/zod", () => ({ zodOutputFormat: (schema: unknown) => schema }));

const agents = vi.hoisted(() => ({
  byToken: {} as Record<string, Record<string, unknown> | "revoked">,
}));
vi.mock("@/lib/agents/require-agent", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/agents/require-agent")>();
  return {
    ...real,
    requireAgent: vi.fn(async (request: { headers: { get(name: string): string | null } }) => {
      const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      const agent = agents.byToken[token];
      if (!agent) throw new real.AgentAuthError("invalid_key");
      if (agent === "revoked") throw new real.AgentAuthError("revoked");
      return agent;
    }),
  };
});
const rateBudget = vi.hoisted(() => ({ consume: vi.fn() }));
vi.mock("@/lib/agents/rate-budget", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agents/rate-budget")>()),
  consumeAgentBudget: rateBudget.consume,
}));
vi.mock("@/lib/agents/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/agent-api/events", () => ({ publish: vi.fn(async () => undefined) }));
vi.mock("@/lib/agents/agent-removal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agents/agent-removal")>()),
  isRemovedFromProject: vi.fn(async () => false),
}));
vi.mock("@/lib/marketing/assets", () => ({ assetForWork: vi.fn(async () => null) }));
vi.mock("@/lib/workflow", () => ({ workflowFor: vi.fn(async () => ({})) }));
// #jev-review: the new ticket's review is its own test (tests/intake/ticket-review.test.ts).
vi.mock("@/lib/ticket-review", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ticket-review")>()),
  reviewNewTicket: vi.fn(async () => null),
}));
// Reading the ticket back (claims, pull request reports) is the issues API's own test: here it is the row as saved.
vi.mock("@/lib/agent-api/issues", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/agent-api/issues")>();
  return {
    ...real,
    readAgentIssue: vi.fn(async (scope: { projectId: string }, id: string) => {
      const row = store.bugs.find((bug) => bug.id === id && bug.projectId === scope.projectId);
      if (!row) throw new (await import("@/lib/agent-api/errors")).IssueApiError(404, "Issue not found.");
      return row;
    }),
  };
});
vi.mock("@/lib/security-findings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/security-findings")>()),
  createFinding: vi.fn(async () => ({ id: "finding-1" })),
}));
vi.mock("@/lib/site-url", () => ({ getSiteUrl: () => "https://ziki.test" }));
const superAdmin = vi.hoisted(() => ({ require: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireSuperAdmin: superAdmin.require, requireUser: vi.fn(), optionalUser: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  costMicroUsd,
  llmBudgetFor,
  organisationUsageReport,
  parseRate,
  parseUsdToMicro,
  releaseLlmReservation,
  reserveLlmBudget,
  settleLlmUsage,
  utcDay,
} from "@/lib/llm-budget";
import { structureIdea } from "@/lib/idea-structuring";
import { ZIKI_LLM_MODEL, aiLogLine, aiUsageLogPath } from "@/lib/ai";
import { marketingQuotaLow, planFromAnswer, splitMarketingRequest, SPLIT_PURPOSE, type SplitAnswer, type SplitContext } from "@/lib/marketing/request-split";
import { POST as createLlmStructured } from "@/app/api/v1/issues/llm-structured/route";
import { POST as createPlain } from "@/app/api/v1/issues/route";
import { saveLlmAllowancesAction, saveLlmRateAction } from "@/app/(app)/superadmin/llm/actions";

const NOW = new Date("2026-12-05T12:00:00Z");
const extraction = {
  title: "Export activity as CSV",
  summary: "People want to download their activity.",
  problem: "There is no way to get activity out of Ziki.",
  proposedSolution: "Add a CSV export to the activity page.",
  acceptanceCriteria: ["The activity page has an Export button", "The file opens in a spreadsheet"],
};
const USAGE = { input_tokens: 1000, output_tokens: 500 };
/** 1000 input tokens at $3/M and 500 output at $15/M. */
const USAGE_COST = 1000 * 3 + 500 * 15;
const answer = (usage = USAGE) => ({ stop_reason: "end_turn", parsed_output: extraction, usage });
const typed = { title: "csv export please", description: "would be nice to get my activity out as csv" };
const actorA = { organisationId: "org-a", userId: "ada" };

function usd(dollars: number) {
  return Math.round(dollars * 1_000_000);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const agentA = { agentId: "agent-a", name: "Ada's agent", ownerId: "ada", organisationId: "org-a", level: "working", burst: false, keyId: "key-a", inactiveAt: null };
const agentB = { agentId: "agent-b", name: "Bea's agent", ownerId: "bea", organisationId: "org-b", level: "working", burst: false, keyId: "key-b", inactiveAt: null };

const ticketBody = (overrides: Record<string, unknown> = {}) => ({
  title: typed.title,
  summaryPlaintext: "People want to download their activity as a CSV file.",
  description: typed.description,
  acknowledgeSimilar: true,
  ...overrides,
});

function post(handler: (request: NextRequest) => Promise<Response>, path: string, body: unknown, options: { token?: string; key?: string | null; projectId?: string } = {}) {
  const headers: Record<string, string> = { authorization: `Bearer ${options.token ?? "key-a"}`, "content-type": "application/json" };
  if (options.key !== null) headers["Idempotency-Key"] = options.key ?? "key-1";
  return handler(new NextRequest(`https://ziki.test/api/v1/${path}?projectId=${options.projectId ?? "p-a"}`, { method: "POST", headers, body: JSON.stringify(body) }));
}
const postLlm = (body: unknown, options?: Parameters<typeof post>[3]) => post(createLlmStructured, "issues/llm-structured", body, options);

function spent(organisationId: string): number {
  return usages().filter((row) => row.organisationId === organisationId)
    .reduce((sum, row) => sum + (row.status === "reserved" ? row.reservedMicroUsd : row.costMicroUsd), 0);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  db.current = client(null);
  store.settings = { freeDailyMicroUsd: usd(0.1), paidDailyMicroUsd: usd(1) };
  store.rates = new Map([[ZIKI_LLM_MODEL, { model: ZIKI_LLM_MODEL, inputUsdPerMillion: new Prisma.Decimal(3), outputUsdPerMillion: new Prisma.Decimal(15) }]]);
  store.usages = [];
  store.subs = [];
  store.memberships = [
    { organisationId: "org-a", userId: "ada", role: "owner" },
    { organisationId: "org-a", userId: "amy", role: "member" },
    { organisationId: "org-b", userId: "bea", role: "owner" },
  ];
  store.projects = [{ id: "p-a", organisationId: "org-a" }, { id: "p-b", organisationId: "org-b" }];
  store.keys = [];
  store.bugs = [];
  store.changes = [];
  store.locks = new Map();
  store.lockCalls = 0;
  agents.byToken = { "key-a": agentA, "key-b": agentB, "key-revoked": "revoked", "key-inactive": { ...agentA, agentId: "agent-p", inactiveAt: new Date() } };
  vi.stubEnv("ZIKI_CLAUDE_API_KEY", "sk-ant-test");
  claude.parse.mockReset().mockResolvedValue(answer());
  rateBudget.consume.mockReset().mockResolvedValue({ allowed: true, kind: "write", limit: 60, remaining: 59 });
  superAdmin.require.mockReset().mockResolvedValue({ id: "root", role: "super_admin" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("charging an LLM call to the organisation's daily allowance", () => {
  it("reserves the worst case before the call and charges what the response says it used, at the stored price", async () => {
    let reservedDuringCall = 0;
    claude.parse.mockImplementationOnce(async () => {
      reservedDuringCall = spent("org-a");
      return answer();
    });
    const outcome = await structureIdea(typed, actorA, new Date());

    expect(outcome.status).toBe("structured");
    // The reservation was in place before Claude was asked, and was bigger than what it then cost.
    expect(reservedDuringCall).toBeGreaterThan(USAGE_COST);
    const [row] = usages();
    expect(row).toMatchObject({ organisationId: "org-a", userId: "ada", agentId: null, status: "settled", inputTokens: 1000, outputTokens: 500, costMicroUsd: USAGE_COST });
    expect(outcome.status === "structured" && outcome.usage).toEqual({ model: ZIKI_LLM_MODEL, inputTokens: 1000, outputTokens: 500, costMicroUsd: USAGE_COST });
    expect((await llmBudgetFor("org-a")).remainingMicroUsd).toBe(usd(0.1) - USAGE_COST);
  });

  it("counts cache reads and writes as input tokens", async () => {
    claude.parse.mockResolvedValueOnce(answer({ input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 300 } as typeof USAGE));
    await structureIdea(typed, actorA, new Date());
    expect(usages()[0]).toMatchObject({ inputTokens: 600, outputTokens: 10, costMicroUsd: 600 * 3 + 10 * 15 });
  });

  it("lets concurrent calls reserve no more than the allowance, however many arrive at once", async () => {
    store.settings = { freeDailyMicroUsd: usd(0.5), paidDailyMicroUsd: usd(1) };
    const gate = deferred<void>();
    claude.parse.mockImplementation(async () => { await gate.promise; return answer(); });

    const runs = Array.from({ length: 20 }, () => structureIdea(typed, actorA, new Date()));
    // Let every request reach Claude or be refused while all the calls that got through are still open.
    for (let i = 0; i < 5000 && (store.lockCalls < 20 || store.locks.size > 0); i++) await tick();
    for (let i = 0; i < 20; i++) await tick();

    const reservation = usages()[0].reservedMicroUsd;
    const fits = Math.floor(usd(0.5) / reservation);
    expect(claude.parse).toHaveBeenCalledTimes(fits);
    expect(spent("org-a")).toBeLessThanOrEqual(usd(0.5));

    gate.resolve();
    const outcomes = await Promise.all(runs);
    expect(outcomes.filter((o) => o.status === "structured")).toHaveLength(fits);
    expect(outcomes.filter((o) => o.status === "budget_exhausted")).toHaveLength(20 - fits);
    expect(spent("org-a")).toBe(fits * USAGE_COST);
  });

  it("charges speech once to the filing organisation and refuses it without allowance", async () => {
    const model = "openai/whisper-large-v3-turbo";
    store.rates.set(model, { model, inputUsdPerMillion: new Prisma.Decimal(3), outputUsdPerMillion: new Prisma.Decimal(0) });
    vi.stubEnv("OPENROUTER_API_KEY", "mock-speech");
    const send = vi.fn(async () => Response.json({ text: "Save is broken.", usage: { seconds: 5.94, cost: 0.00001979 } }));
    vi.stubGlobal("fetch", send);
    try {
      const file = { contentType: "audio/mpeg", data: new Uint8Array([0x49, 0x44, 0x33]) };
      const actor = { organisationId: "org-a", agentId: "agent-a" };
      expect(await transcribeRecording(file, actor, "voice", new Date())).toMatchObject({ transcriptionStatus: "ready" });
      expect(usages()).toMatchObject([{ bugId: "voice", status: "settled", purpose: "audio_transcription", costMicroUsd: 18 }]);
      expect((await llmBudgetFor("org-a")).remainingMicroUsd).toBe(usd(0.1) - 18);
      expect((await llmBudgetFor("org-b")).usedMicroUsd).toBe(0);
      store.settings = { freeDailyMicroUsd: 18, paidDailyMicroUsd: 18 };
      expect(await transcribeRecording(file, actor, "another", new Date())).toEqual({ transcriptionStatus: "budget_exhausted" });
      expect(send).toHaveBeenCalledTimes(1);
      expect(spent("org-a")).toBe(18);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses once the day's allowance can't cover another call, and makes no call", async () => {
    let structured = 0;
    while ((await structureIdea(typed, actorA, new Date())).status === "structured") structured++;
    expect(structured).toBeGreaterThan(0);
    const calls = claude.parse.mock.calls.length;

    const outcome = await structureIdea(typed, actorA, new Date());
    expect(outcome.status).toBe("budget_exhausted");
    expect(claude.parse).toHaveBeenCalledTimes(calls);
    expect(spent("org-a")).toBeLessThanOrEqual(usd(0.1));
  });

  it("starts a fresh allowance at midnight UTC, not before", async () => {
    vi.setSystemTime(new Date("2026-12-05T23:59:59.000Z"));
    while ((await structureIdea(typed, actorA, new Date())).status === "structured");
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("budget_exhausted");

    vi.setSystemTime(new Date("2026-12-05T23:59:59.999Z"));
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("budget_exhausted");

    vi.setSystemTime(new Date("2026-12-06T00:00:00.000Z"));
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("structured");
    expect((await llmBudgetFor("org-a")).day).toBe("2026-12-06");
    expect(utcDay(new Date("2026-12-06T00:30:00+01:00")).toISOString()).toBe("2026-12-05T00:00:00.000Z");
  });

  it("fails closed with no allowance or no price set: no call, no charge", async () => {
    store.settings = null;
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("not_configured");

    store.settings = { freeDailyMicroUsd: null, paidDailyMicroUsd: usd(1) };
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("not_configured");

    store.settings = { freeDailyMicroUsd: usd(0.1), paidDailyMicroUsd: usd(1) };
    store.rates.clear();
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("not_configured");

    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
  });

  it("charges nothing and reserves nothing without an API key, or for an idea already in the headings", async () => {
    vi.stubEnv("ZIKI_CLAUDE_API_KEY", "");
    expect(await structureIdea(typed, actorA, new Date())).toEqual({ status: "not_configured" });

    const written = "## Summary\nExport.\n\n## Problem\nNo export.\n\n## Acceptance Criteria\n- [ ] Works";
    // Already in the headings: saved as sent even on a server with no LLM key.
    expect(await structureIdea({ title: "Export", description: written }, actorA, new Date())).toEqual({ status: "skipped", reason: "already_structured" });
    vi.stubEnv("ZIKI_CLAUDE_API_KEY", "sk-ant-test");
    expect(await structureIdea({ title: "Export", description: written }, actorA, new Date())).toEqual({ status: "skipped", reason: "already_structured" });

    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
  });

  it("makes no call for a request asked more than 12 hours ago, and writes nothing up", async () => {
    const outcome = await structureIdea(typed, actorA, new Date(NOW.getTime() - 13 * 60 * 60 * 1000));
    expect(outcome).toMatchObject({ status: "failed", usage: null, usageId: null });
    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
  });

  it("tries a failed call once, never again, and gives the reservation back (#ai)", async () => {
    claude.parse.mockRejectedValueOnce(new Error("network down"));
    const outcome = await structureIdea(typed, actorA, new Date());
    expect(outcome).toMatchObject({ status: "failed", usage: null });
    expect(claude.parse).toHaveBeenCalledTimes(1);
    expect(usages()[0]).toMatchObject({ status: "released", costMicroUsd: 0 });
    expect((await llmBudgetFor("org-a")).usedMicroUsd).toBe(0);
  });

  it("charges a call that answered but declined, or ran out of tokens, for what it used", async () => {
    claude.parse.mockResolvedValueOnce({ stop_reason: "refusal", parsed_output: null, usage: USAGE });
    expect(await structureIdea(typed, actorA, new Date())).toMatchObject({ status: "failed", usage: { costMicroUsd: USAGE_COST } });
    claude.parse.mockResolvedValueOnce({ stop_reason: "max_tokens", parsed_output: null, usage: { input_tokens: 1000, output_tokens: 2000 } });
    expect(await structureIdea(typed, actorA, new Date())).toMatchObject({ status: "failed" });
    expect(spent("org-a")).toBe(USAGE_COST + 1000 * 3 + 2000 * 15);
  });

  it("charges nothing and calls nothing for a request with no organisation, or dated in the future (#ai)", async () => {
    expect(await structureIdea(typed, { organisationId: "", userId: "ada" }, new Date())).toMatchObject({ status: "not_configured" });
    expect(await structureIdea(typed, actorA, new Date(NOW.getTime() + 60 * 60 * 1000))).toMatchObject({ status: "failed", usageId: null });
    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
  });

  it("logs where each call was made and for whom, never the key, prompt or answer (#ai)", () => {
    const line = JSON.parse(aiLogLine({
      request: { actor: actorA, purpose: "idea_structuring", where: "idea-structuring", requestedAt: NOW, model: ZIKI_LLM_MODEL, worstCase: { inputTokens: 10, outputTokens: 10 } },
      provider: "claude", now: NOW, status: "ok", usageId: "u1", tokens: { inputTokens: 1000, outputTokens: 500 }, costMicroUsd: USAGE_COST,
    }));
    expect(line).toMatchObject({ status: "ok", purpose: "idea_structuring", where: "idea-structuring", organisationId: "org-a", userId: "ada", usageId: "u1", costMicroUsd: USAGE_COST });
    expect(JSON.stringify(line)).not.toContain("sk-ant");
    expect(Object.keys(line)).not.toEqual(expect.arrayContaining(["prompt"]));
    expect(aiUsageLogPath({ AI_USAGE_LOG: "/data/ai.log" })).toBe("/data/ai.log");
    expect(aiUsageLogPath({ VITEST: "true" })).toBeNull();
  });

  it("settles a reservation once: settling or releasing again changes nothing", async () => {
    const reserved = await reserveLlmBudget({ actor: actorA, purpose: "test", model: ZIKI_LLM_MODEL, worstCase: { inputTokens: 100, outputTokens: 100 } });
    if (!reserved.ok) throw new Error("expected a reservation");
    expect(await settleLlmUsage(reserved.reservation.id, { inputTokens: 10, outputTokens: 10 })).toBe(180);
    expect(await settleLlmUsage(reserved.reservation.id, { inputTokens: 100_000, outputTokens: 100_000 })).toBe(180);
    await releaseLlmReservation(reserved.reservation.id);
    expect(usages()[0]).toMatchObject({ status: "settled", costMicroUsd: 180 });
  });

  it("keeps what the provider says a call cost beside the charge, charging the stored price (#jev-review)", async () => {
    store.rates.set("typesafe/jev-1.14", { model: "typesafe/jev-1.14", inputUsdPerMillion: new Prisma.Decimal("0.042"), outputUsdPerMillion: new Prisma.Decimal("0.042") });
    const reserved = await reserveLlmBudget({ actor: actorA, purpose: "idea_review", model: "typesafe/jev-1.14", worstCase: { inputTokens: 3000, outputTokens: 1000 } });
    if (!reserved.ok) throw new Error("expected a reservation");
    // 528 + 47 tokens at $0.042 per million: 24.15 micro-dollars, rounded up.
    expect(await settleLlmUsage(reserved.reservation.id, { inputTokens: 528, outputTokens: 47 }, NOW, 0.000022176)).toBe(25);
    expect(usages()[0]).toMatchObject({ purpose: "idea_review", status: "settled", costMicroUsd: 25 });
    expect(String(usages()[0].reportedCostUsd)).toBe("0.00002218");
    expect((await llmBudgetFor("org-a")).remainingMicroUsd).toBe(usd(0.1) - 25);
  });

  it("refuses a Jev call once the day's allowance can't cover its worst case", async () => {
    store.rates.set("typesafe/jev-1.14", { model: "typesafe/jev-1.14", inputUsdPerMillion: new Prisma.Decimal("0.042"), outputUsdPerMillion: new Prisma.Decimal("0.042") });
    store.settings = { freeDailyMicroUsd: 100, paidDailyMicroUsd: 100 };
    const reserved = await reserveLlmBudget({ actor: actorA, purpose: "idea_review", model: "typesafe/jev-1.14", worstCase: { inputTokens: 3_000_000, outputTokens: 1000 } });
    expect(reserved).toMatchObject({ ok: false, reason: "exhausted" });
    expect(usages()).toEqual([]);
  });

  it("prices tokens from the stored rate, rounding up to the micro-dollar", () => {
    const rate = { inputUsdPerMillion: new Prisma.Decimal("0.25"), outputUsdPerMillion: new Prisma.Decimal("1.25") };
    expect(costMicroUsd(rate, { inputTokens: 3, outputTokens: 1 })).toBe(2);
    expect(costMicroUsd(rate, { inputTokens: -50, outputTokens: 0 })).toBe(0);
  });
});

describe("structuring an idea as it is submitted (#idea-intake)", () => {
  it("writes what the person typed up as a titled idea with the standard headings, keeping their words", async () => {
    const words = "would be nice to get my activity out as csv";
    const result = await structureIdea({ title: words, description: words }, actorA, new Date());
    if (result.status !== "structured") throw new Error(`expected a write-up, got ${result.status}`);
    expect(result.idea.title).toBe("Export activity as CSV");
    expect(result.idea.description).toContain("## Summary");
    expect(result.idea.description).toContain("## Acceptance Criteria\n- [ ] The activity page has an Export button");
    expect(result.idea.description).toContain(`## Original request\n${words}`);
  });

  it("structures a short idea too", async () => {
    const result = await structureIdea({ title: "random idea for testing", description: "random idea for testing" }, actorA, new Date());
    expect(result.status === "structured" && result.idea.title).toBe("Export activity as CSV");
  });

  it("leaves an idea already in the standard headings as it is, without calling Claude", async () => {
    const written = "## Summary\nExport.\n\n## Problem\nNo export.\n\n## Acceptance Criteria\n- [ ] Works";
    expect((await structureIdea({ title: "Export", description: written }, actorA, new Date())).status).toBe("skipped");
    expect(claude.parse).not.toHaveBeenCalled();
  });

  it("writes nothing up when there is no key, the call fails, or Claude declines", async () => {
    vi.stubEnv("ZIKI_CLAUDE_API_KEY", "");
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("not_configured");

    vi.stubEnv("ZIKI_CLAUDE_API_KEY", "sk-ant-test");
    claude.parse.mockRejectedValueOnce(new Error("network down"));
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("failed");

    claude.parse.mockResolvedValueOnce({ stop_reason: "refusal", parsed_output: null, usage: USAGE });
    expect((await structureIdea(typed, actorA, new Date())).status).toBe("failed");
  });
});

describe("free or paid: decided from the server's subscription records only", () => {
  const later = new Date("2027-01-01T00:00:00Z");
  const sub = (status: string, currentPeriodEnd: Date | null, organisationId = "org-a") =>
    ({ organisationId, status, currentPeriodEnd, cancelAtPeriodEnd: false, members: 2 });

  it("gives the paid allowance while the organisation's plan is active or trialing and paid up", async () => {
    store.subs = [sub("active", later)];
    expect(await organisationPlan(db.current as never, "org-a", NOW)).toMatchObject({ name: "startup", paid: true });
    expect((await llmBudgetFor("org-a")).allowanceMicroUsd).toBe(usd(1));
    store.subs = [sub("trialing", null)];
    expect(await organisationPlan(db.current as never, "org-a", NOW)).toMatchObject({ paid: true });
  });

  it("gives the free allowance for a late, cancelled or lapsed plan, or another organisation's plan", async () => {
    for (const row of [
      sub("past_due", later),
      sub("canceled", later),
      sub("active", new Date("2026-12-01T00:00:00Z")),
      sub("active", later, "org-b"),
    ]) {
      store.subs = [row];
      expect(await organisationPlan(db.current as never, "org-a", NOW)).toMatchObject({ name: "free", paid: false });
    }
    expect((await llmBudgetFor("org-a")).allowanceMicroUsd).toBe(usd(0.1));
  });
});

describe("POST /api/v1/issues/llm-structured", () => {
  it("writes the ticket up, saves it, and answers with the usage and the budget left", async () => {
    const response = await postLlm(ticketBody());
    expect(response.status).toBe(201);
    const json = await response.json();
    expect(json.issue).toMatchObject({ title: "Export activity as CSV", createdByAgentId: "agent-a" });
    expect(json.issue.description).toContain("## Original request\nwould be nice to get my activity out as csv");
    expect(json.llm).toEqual({
      structured: true,
      skipped: null,
      charged: true,
      usage: { model: ZIKI_LLM_MODEL, inputTokens: 1000, outputTokens: 500, costUsd: USAGE_COST / 1_000_000 },
      budget: { day: "2026-12-05", plan: "free", allowanceUsd: 0.1, usedUsd: USAGE_COST / 1_000_000, remainingUsd: (usd(0.1) - USAGE_COST) / 1_000_000 },
    });
    // Charged to the agent and its organisation, and the call names the ticket it wrote.
    expect(usages()[0]).toMatchObject({ organisationId: "org-a", agentId: "agent-a", userId: null, bugId: json.issue.id, status: "settled" });
  });

  it("refuses with 402 llm_budget_exhausted when the allowance is used up, creating nothing and calling nothing", async () => {
    while ((await structureIdea(typed, actorA, new Date())).status === "structured");
    const calls = claude.parse.mock.calls.length;

    const response = await postLlm(ticketBody());
    expect(response.status).toBe(402);
    const json = await response.json();
    expect(json).toMatchObject({ error: "llm_budget_exhausted", upgradeUrl: "https://ziki.test/org-a/settings?section=plan", budget: { plan: "free" } });
    expect(json.message).toMatch(/not subscribed to more LLM usage/);
    expect(json.message).toMatch(/Startup and Business/);
    expect(claude.parse).toHaveBeenCalledTimes(calls);
    expect(store.bugs).toEqual([]);
    // The key is free again, so the same request can be retried once there is allowance.
    expect(store.keys).toEqual([]);
  });

  it("replays a retry without a second call or charge", async () => {
    const first = await (await postLlm(ticketBody())).json();
    const again = await postLlm(ticketBody());
    expect(again.status).toBe(200);
    const json = await again.json();
    expect(json).toMatchObject({ replayed: true, issue: { id: first.issue.id }, llm: { structured: true, charged: false, usage: { costUsd: USAGE_COST / 1_000_000 } } });
    expect(claude.parse).toHaveBeenCalledTimes(1);
    expect(usages()).toHaveLength(1);
    expect(store.bugs).toHaveLength(1);
  });

  it("replays even when the allowance has since run out: a replay is never charged or refused", async () => {
    await postLlm(ticketBody());
    while ((await structureIdea(typed, actorA, new Date())).status === "structured");
    const calls = claude.parse.mock.calls.length;
    const again = await postLlm(ticketBody());
    expect(again.status).toBe(200);
    expect(claude.parse).toHaveBeenCalledTimes(calls);
  });

  it("makes one call for concurrent requests with the same key", async () => {
    const gate = deferred<void>();
    claude.parse.mockImplementation(async () => { await gate.promise; return answer(); });
    const first = postLlm(ticketBody());
    for (let i = 0; i < 100 && claude.parse.mock.calls.length === 0; i++) await tick();
    const second = await postLlm(ticketBody());
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: "idempotency_conflict" });
    gate.resolve();
    expect((await first).status).toBe(201);
    expect(claude.parse).toHaveBeenCalledTimes(1);
    expect(usages()).toHaveLength(1);
  });

  it("won't replay a key used on POST /api/v1/issues, which made a different ticket", async () => {
    expect((await post(createPlain, "issues", ticketBody())).status).toBe(201);
    const response = await postLlm(ticketBody());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "idempotency_conflict" });
    expect(claude.parse).not.toHaveBeenCalled();
  });

  it.each([
    ["organisationId", { organisationId: "org-b" }],
    ["orgId", { orgId: "org-b" }],
    ["cost", { costUsd: 0 }],
    ["tokens", { inputTokens: 0, outputTokens: 0 }],
    ["plan", { plan: "paid" }],
    ["budget", { budget: { allowanceUsd: 1000 } }],
    ["allowance", { allowanceUsd: 1000, llmBudget: 1000 }],
    ["model", { model: "claude-cheap" }],
    ["usage", { usage: { costUsd: 0 } }],
    ["skip", { skipLlm: true, llmStructured: false }],
  ])("refuses a client-supplied %s, calling and charging nothing", async (_label, extra) => {
    const response = await postLlm(ticketBody(extra));
    expect(response.status).toBe(422);
    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
    expect(store.bugs).toEqual([]);
  });

  it("can't spend another organisation's allowance: org A's key with org B's project is not found", async () => {
    const response = await postLlm(ticketBody(), { projectId: "p-b" });
    expect(response.status).toBe(404);
    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
  });

  it("charges each organisation only for its own calls, and shows each only its own budget", async () => {
    const a = await (await postLlm(ticketBody())).json();
    const b = await (await postLlm(ticketBody(), { token: "key-b", projectId: "p-b" })).json();
    expect(a.llm.budget.usedUsd).toBe(USAGE_COST / 1_000_000);
    expect(b.llm.budget.usedUsd).toBe(USAGE_COST / 1_000_000);
    expect(usages().map((row) => [row.organisationId, row.agentId])).toEqual([["org-a", "agent-a"], ["org-b", "agent-b"]]);
    const report = await organisationUsageReport("org-a");
    expect(report.byAgent.map((row) => row.agentId)).toEqual(["agent-a"]);
    expect(report.totalToday.costMicroUsd).toBe(USAGE_COST);
  });

  it("refuses a revoked or unknown key (401) and an inactive agent (423) before any call", async () => {
    expect((await postLlm(ticketBody(), { token: "key-revoked" })).status).toBe(401);
    expect((await postLlm(ticketBody(), { token: "nope" })).status).toBe(401);
    expect((await postLlm(ticketBody(), { token: "key-inactive" })).status).toBe(423);
    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
  });

  it("keeps the agent's write rate limit: charged as a write, and over it nothing is called", async () => {
    await postLlm(ticketBody());
    expect(rateBudget.consume).toHaveBeenCalledWith(expect.objectContaining({ id: "agent-a" }), "write");

    rateBudget.consume.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30, kind: "write", limit: 60, remaining: 0 });
    const limited = await postLlm(ticketBody(), { key: "key-2" });
    expect(limited.status).toBe(429);
    expect(claude.parse).toHaveBeenCalledTimes(1);
  });

  it("requires an Idempotency-Key before any call", async () => {
    expect((await postLlm(ticketBody(), { key: null })).status).toBe(400);
    expect(claude.parse).not.toHaveBeenCalled();
  });

  it("saves a marketing task or a security finding as sent, without a call or a charge", async () => {
    const marketing = await postLlm(ticketBody({ track: "marketing", rationale: "Our launch needs a CSV export story." }), { key: "m-1" });
    const security = await postLlm(ticketBody({ security: { severity: "high" } }), { key: "s-1" });
    expect(marketing.status).toBe(201);
    expect(security.status).toBe(201);
    expect((await marketing.json()).llm).toMatchObject({ structured: false, skipped: "marketing_track", charged: false });
    expect((await security.json()).llm).toMatchObject({ structured: false, skipped: "security_finding", charged: false });
    expect(claude.parse).not.toHaveBeenCalled();
    expect(usages()).toEqual([]);
  });

  it("creates nothing when the call fails, gives the reservation back and lets the same key retry", async () => {
    claude.parse.mockRejectedValueOnce(new Error("network down"));
    const failed = await postLlm(ticketBody());
    expect(failed.status).toBe(502);
    expect(await failed.json()).toMatchObject({ error: "llm_structuring_failed", usage: null });
    expect(store.bugs).toEqual([]);
    expect(usages()[0]).toMatchObject({ status: "released", costMicroUsd: 0 });

    const retried = await postLlm(ticketBody());
    expect(retried.status).toBe(201);
    expect(claude.parse).toHaveBeenCalledTimes(2);
  });

  it("refuses with 503 llm_unavailable when no allowance or price is set, or there is no key", async () => {
    store.rates.clear();
    const response = await postLlm(ticketBody());
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "llm_unavailable" });
    vi.stubEnv("ZIKI_CLAUDE_API_KEY", "");
    expect((await postLlm(ticketBody(), { key: "key-2" })).status).toBe(503);
    expect(claude.parse).not.toHaveBeenCalled();
    expect(store.bugs).toEqual([]);
  });
});

describe("only super admins set prices and allowances", () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return data;
  };

  it("refuses anyone who isn't a super admin, changing nothing", async () => {
    superAdmin.require.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(saveLlmAllowancesAction({}, form({ freeDailyUsd: "1000", paidDailyUsd: "1000" }))).rejects.toThrow();
    await expect(saveLlmRateAction({}, form({ model: ZIKI_LLM_MODEL, inputUsdPerMillion: "0", outputUsdPerMillion: "0" }))).rejects.toThrow();
    expect(store.settings).toEqual({ freeDailyMicroUsd: usd(0.1), paidDailyMicroUsd: usd(1) });
    expect(store.rates.get(ZIKI_LLM_MODEL)?.inputUsdPerMillion.toString()).toBe("3");
    expect(store.changes).toEqual([]);
  });

  it("saves a super admin's allowances and price, with a record of who changed what", async () => {
    // A model id with its provider, as OpenRouter names Jev (#jev-review).
    expect(await saveLlmRateAction({}, form({ model: "typesafe/jev-1.14", inputUsdPerMillion: "0.042", outputUsdPerMillion: "0.042" }))).toEqual({ message: "Price saved." });
    expect(store.rates.get("typesafe/jev-1.14")?.inputUsdPerMillion.toString()).toBe("0.042");
    store.changes = [];
    expect(await saveLlmAllowancesAction({}, form({ freeDailyUsd: "0.25", paidDailyUsd: "$2" }))).toEqual({ message: "Allowances saved." });
    expect(store.settings).toMatchObject({ freeDailyMicroUsd: 250_000, paidDailyMicroUsd: 2_000_000 });
    expect(await saveLlmRateAction({}, form({ model: ZIKI_LLM_MODEL, inputUsdPerMillion: "2.5", outputUsdPerMillion: "12" }))).toEqual({ message: "Price saved." });
    expect(store.rates.get(ZIKI_LLM_MODEL)?.outputUsdPerMillion.toString()).toBe("12");
    expect(store.changes).toEqual([
      expect.objectContaining({ changedById: "root", subject: "allowances", after: { freeDailyMicroUsd: 250_000, paidDailyMicroUsd: 2_000_000 } }),
      expect.objectContaining({ changedById: "root", subject: `rate:${ZIKI_LLM_MODEL}`, after: { inputUsdPerMillion: "2.5", outputUsdPerMillion: "12" } }),
    ]);
  });

  it("refuses amounts that aren't plain, bounded dollars", async () => {
    for (const bad of ["-1", "abc", "1e3", "", "1001", "0.1234567", "NaN"]) {
      expect(parseUsdToMicro(bad, 1000)).toBeNull();
      expect(await saveLlmAllowancesAction({}, form({ freeDailyUsd: bad, paidDailyUsd: "1" }))).toHaveProperty("error");
    }
    for (const bad of ["-3", "x", "10001", "1.23456"]) {
      expect(parseRate(bad)).toBeNull();
      expect(await saveLlmRateAction({}, form({ model: ZIKI_LLM_MODEL, inputUsdPerMillion: bad, outputUsdPerMillion: "1" }))).toHaveProperty("error");
    }
    expect(await saveLlmRateAction({}, form({ model: "bad model; drop", inputUsdPerMillion: "1", outputUsdPerMillion: "1" }))).toHaveProperty("error");
    expect(store.changes).toEqual([]);
  });
});

describe("the Marketing box's request split (#marketing-request-split)", () => {
  const types = [{ id: "t-pages", name: "Pages" }, { id: "t-content", name: "Content" }, { id: "t-social", name: "Social" }];
  const context: SplitContext = {
    organisationId: "org-a", projectId: "p-a", projectName: "Acme", siteUrl: "https://acme.dev", types,
    assets: [
      { id: "about", slug: "about-us", name: "About Us", typeId: "t-pages", isFolder: false, parentId: null, completion: 60 },
      { id: "cars", slug: "car-pages", name: "Car Pages", typeId: "t-pages", isFolder: true, parentId: null, completion: null },
    ],
  };
  const asset = (overrides: Partial<SplitAnswer["assets"][number]>): SplitAnswer["assets"][number] => ({
    key: "a1", existingAssetId: null, name: "Contact Page", typeId: "t-pages", isFolder: false, parent: null, url: null, completion: 0, completionNote: "Doesn't exist yet.", ...overrides,
  });
  const task = (overrides: Partial<SplitAnswer["tasks"][number]>): SplitAnswer["tasks"][number] => ({
    assetKey: "a1", title: "Write the contact page", description: "A page with the office address and how to reach us.", rationale: "People need to reach us.", ...overrides,
  });
  const split: SplitAnswer = { reply: "I added a Contact Page with a task to write it.", assets: [asset({})], tasks: [task({})] };

  it("charges the split to the organisation's allowance, as every LLM call is", async () => {
    claude.parse.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: split, usage: USAGE });
    const outcome = await splitMarketingRequest([{ role: "user", content: "Add a page with our address" }], context, actorA, { where: "test", requestedAt: new Date() });
    expect(outcome.status).toBe("planned");
    expect(usages()).toEqual([expect.objectContaining({ organisationId: "org-a", userId: "ada", purpose: SPLIT_PURPOSE, status: "settled", costMicroUsd: USAGE_COST })]);
    expect((await llmBudgetFor("org-a")).remainingMicroUsd).toBe(usd(0.1) - USAGE_COST);
  });

  it("routes a launch-video request into a new Videos asset and a task for the actual video", async () => {
    const videoContext = { ...context, types: [...types, { id: "t-video", name: "Videos" }] };
    const answer: SplitAnswer = {
      reply: "I filed the launch video.",
      assets: [asset({ name: "Launch Video", typeId: "t-video" })],
      tasks: [task({ title: "Generate the launch video", description: "Generate and deliver the playable launch video using the supplied brand material." })],
    };
    claude.parse.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: answer, usage: USAGE });
    const outcome = await splitMarketingRequest([{ role: "user", content: "Make a launch video" }], videoContext, actorA, { where: "test", requestedAt: new Date() });
    expect(outcome.status).toBe("planned");
    if (outcome.status !== "planned") throw new Error("Expected a video plan");
    expect(outcome.plan.assets).toEqual([expect.objectContaining({ name: "Launch Video", typeId: "t-video", existingId: null, isFolder: false })]);
    expect(outcome.plan.tasks).toEqual([expect.objectContaining({ assetKey: outcome.plan.assets[0].key, title: "Generate the launch video", description: expect.stringContaining("playable launch video") })]);
  });

  it("makes nothing and asks no model once the day's allowance is used up, and the page says so before anyone types", async () => {
    usages().push({
      id: "spent", organisationId: "org-a", day: new Date(Date.UTC(2026, 11, 5)), purpose: "idea_structuring", model: ZIKI_LLM_MODEL, userId: "ada", agentId: null,
      bugId: null, status: "settled", reservedMicroUsd: usd(0.1), inputTokens: 0, outputTokens: 0, costMicroUsd: usd(0.099),
      inputUsdPerMillion: new Prisma.Decimal(3), outputUsdPerMillion: new Prisma.Decimal(15), createdAt: NOW, settledAt: NOW,
    });
    const outcome = await splitMarketingRequest([{ role: "user", content: "Add a page with our address" }], context, actorA, { where: "test", requestedAt: new Date() });
    expect(outcome.status).toBe("budget_exhausted");
    expect(claude.parse).not.toHaveBeenCalled();
    await expect(marketingQuotaLow("org-a")).resolves.toEqual({ low: true, plan: "free" });
    // Another organisation's allowance is its own.
    await expect(marketingQuotaLow("org-b")).resolves.toEqual({ low: false, plan: "free" });
  });

  it("reuses an existing asset by name, keeps folders one level deep and of one type, and drops what it can't place", () => {
    const plan = planFromAnswer({
      reply: "Done.",
      assets: [
        asset({ key: "a1", name: "about us", completion: 10 }),
        asset({ key: "a2", name: "Tesla Model 3 Page", parent: "cars" }),
        asset({ key: "a3", name: "Launch Post", typeId: "t-content", parent: "cars" }),
        asset({ key: "a4", name: "Bike Pages", isFolder: true }),
        asset({ key: "a5", name: "BMX Page", parent: "a4" }),
        asset({ key: "a6", name: "Ghost", typeId: "not-a-type" }),
      ],
      tasks: [task({ assetKey: "a1", title: "Add the office address" }), task({ assetKey: "a5", title: "Write the BMX page" }), task({ assetKey: "a6" }), task({ assetKey: "nope" })],
    }, context);
    const byKey = Object.fromEntries(plan.assets.map((planned) => [planned.key, planned]));
    // "about us" is the existing About Us page, and keeps its completion.
    expect(byKey.a1).toMatchObject({ existingId: "about", name: "About Us", completion: 60 });
    expect(byKey.a2).toMatchObject({ existingId: null, parent: { existingId: "cars" } });
    // A content asset can't go in a folder of pages.
    expect(byKey.a3.parent).toBeNull();
    expect(byKey.a5.parent).toEqual({ key: "a4" });
    expect(byKey.a6).toBeUndefined();
    expect(plan.tasks.map((planned) => planned.title)).toEqual(["Add the office address", "Write the BMX page"]);
  });

  it("from an asset's page, puts every task on that asset and makes no other", () => {
    const about = context.assets[0];
    const plan = planFromAnswer({
      reply: "Done.",
      assets: [asset({ key: "a1", name: "Team Page" }), asset({ key: "a2", name: "Launch Post", typeId: "t-content" })],
      tasks: [task({ assetKey: "a1", title: "Add a team section" }), task({ assetKey: "a2", title: "Write a post about it" })],
    }, { ...context, focus: { id: about.id, name: about.name, typeId: about.typeId, isFolder: false, completion: about.completion } });
    expect(plan.assets).toEqual([expect.objectContaining({ existingId: "about", name: "About Us" })]);
    expect(plan.tasks.map((planned) => planned.assetKey)).toEqual([plan.assets[0].key, plan.assets[0].key]);
  });

  it("from a folder's page, adds new sub-assets to the folder and drops work outside it", () => {
    const withChild: SplitContext = {
      ...context,
      assets: [...context.assets, { id: "corolla", slug: "toyota-corolla-page", name: "Toyota Corolla Page", typeId: "t-pages", isFolder: false, parentId: "cars", completion: 20 }],
      focus: { id: "cars", name: "Car Pages", typeId: "t-pages", isFolder: true, completion: null },
    };
    const plan = planFromAnswer({
      reply: "Done.",
      assets: [
        asset({ key: "a1", name: "Porsche 911 Page" }),
        asset({ key: "a2", existingAssetId: "corolla", name: "Toyota Corolla Page" }),
        asset({ key: "a3", existingAssetId: "about", name: "About Us" }),
        asset({ key: "a4", name: "Car Launch Post", typeId: "t-content" }),
      ],
      tasks: [task({ assetKey: "a1", title: "Write the Porsche 911 page" }), task({ assetKey: "a2", title: "Refresh the Corolla page" }), task({ assetKey: "a3", title: "Link the cars" }), task({ assetKey: "a4", title: "Write the post" })],
    }, withChild);
    const byKey = Object.fromEntries(plan.assets.map((planned) => [planned.key, planned]));
    expect(byKey.a1).toMatchObject({ existingId: null, parent: { existingId: "cars" } });
    expect(byKey.a2).toMatchObject({ existingId: "corolla" });
    expect(byKey.a3).toBeUndefined();
    expect(byKey.a4).toBeUndefined();
    expect(plan.tasks.map((planned) => planned.title)).toEqual(["Write the Porsche 911 page", "Refresh the Corolla page"]);
  });
});
