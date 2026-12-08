import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DISCOUNT_SUBSCRIPTION_STATUSES } from "@/lib/coins/plans";
import { financeHref } from "@/lib/finance-paths";
import { getSiteUrl } from "@/lib/site-url";
import { logger } from "@/lib/logger";

/**
 * #llm-budget: every LLM call Ziki makes for an organisation is charged to that organisation's daily allowance.
 *
 * - The allowance is money (micro-dollars, 1 = $0.000001) per UTC day: one value for a free organisation and a higher
 *   one for a paying organisation, both set by super admins (`LlmBudgetSettings`).
 * - The price of a model is stored (`LlmModelRate`, dollars per million tokens), set by super admins, never fetched.
 * - Before a call, the worst case it could cost is reserved under a per-organisation lock, so concurrent calls can't
 *   spend past the allowance. After it, the reservation settles at what the response's usage says it cost, or is
 *   released when the call made no usage.
 * - Missing allowance or price: no call is made (fail closed).
 *
 * Which allowance applies is decided here, from server state only: an organisation is paying while one of its owners
 * has a paid-up Ziki plan (`CoinSubscription` active or trialing, its period not over).
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const MICRO_PER_USD = 1_000_000;
/** The most a super admin may set for one organisation's day, in dollars: a typo can't open the tap. */
export const MAX_DAILY_ALLOWANCE_USD = 1000;
/** The most a super admin may set as a price, in dollars per million tokens. */
export const MAX_RATE_USD_PER_MILLION = 10_000;

export type LlmPlan = "free" | "paid";

/** Who a call is charged to and made for. Always built on the server from the signed-in person or the agent key. */
export type LlmActor = { organisationId: string; userId?: string | null; agentId?: string | null };

export type LlmTokens = { inputTokens: number; outputTokens: number };

export type LlmRate = { model: string; inputUsdPerMillion: Prisma.Decimal; outputUsdPerMillion: Prisma.Decimal };

/** An organisation's allowance today, as the API and the pages show it. */
export type LlmBudget = {
  /** The UTC day, `YYYY-MM-DD`. */
  day: string;
  plan: LlmPlan;
  /** False when no allowance is set for the plan: no LLM call is made. */
  configured: boolean;
  allowanceMicroUsd: number;
  usedMicroUsd: number;
  remainingMicroUsd: number;
};

/** Midnight UTC of `now`'s day: the day a call counts against. */
export function utcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function dayKey(day: Date): string {
  return day.toISOString().slice(0, 10);
}

/**
 * What `tokens` cost at `rate`, in micro-dollars, rounded up. A price in dollars per million tokens is exactly
 * micro-dollars per token.
 */
export function costMicroUsd(rate: Pick<LlmRate, "inputUsdPerMillion" | "outputUsdPerMillion">, tokens: LlmTokens): number {
  const input = new Prisma.Decimal(Math.max(0, Math.trunc(tokens.inputTokens)));
  const output = new Prisma.Decimal(Math.max(0, Math.trunc(tokens.outputTokens)));
  return input.mul(rate.inputUsdPerMillion).add(output.mul(rate.outputUsdPerMillion)).ceil().toNumber();
}

export function microToUsd(micro: number): number {
  return Math.round(micro) / MICRO_PER_USD;
}

/** `$0.1234`: up to four decimals, at least two. */
export function formatMicroUsd(micro: number): string {
  const usd = micro / MICRO_PER_USD;
  const text = usd.toFixed(4).replace(/(\.\d\d\d?)0+$/, "$1").replace(/(\.\d\d)0$/, "$1");
  return `$${text}`;
}

/** Dollars typed by a super admin ("0.10", "1") as micro-dollars, or null when it isn't a usable amount. */
export function parseUsdToMicro(raw: unknown, max: number): number | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/^\$/, "");
  if (!/^\d{1,7}(\.\d{1,6})?$/.test(value)) return null;
  const micro = new Prisma.Decimal(value).mul(MICRO_PER_USD);
  if (micro.gt(new Prisma.Decimal(max).mul(MICRO_PER_USD))) return null;
  return micro.toNumber();
}

/** A price typed by a super admin ("3", "15.5"), in dollars per million tokens, or null. */
export function parseRate(raw: unknown): Prisma.Decimal | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/^\$/, "");
  if (!/^\d{1,5}(\.\d{1,4})?$/.test(value)) return null;
  const rate = new Prisma.Decimal(value);
  return rate.gt(MAX_RATE_USD_PER_MILLION) ? null : rate;
}

/** Paying while one of the organisation's owners has a paid-up plan. Server state only. */
export async function organisationPlan(db: Db, organisationId: string, now: Date = new Date()): Promise<LlmPlan> {
  const paid = await db.coinSubscription.findFirst({
    where: {
      status: { in: [...DISCOUNT_SUBSCRIPTION_STATUSES] },
      OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: now } }],
      user: { memberships: { some: { organisationId, role: "owner" } } },
    },
    select: { id: true },
  });
  return paid ? "paid" : "free";
}

/** The allowance the organisation gets today, or null when none is set for its plan. */
export async function organisationAllowance(db: Db, organisationId: string, now: Date = new Date()): Promise<{ plan: LlmPlan; allowanceMicroUsd: number | null }> {
  const [settings, plan] = await Promise.all([
    db.llmBudgetSettings.findUnique({ where: { id: "default" }, select: { freeDailyMicroUsd: true, paidDailyMicroUsd: true } }),
    organisationPlan(db, organisationId, now),
  ]);
  const value = plan === "paid" ? settings?.paidDailyMicroUsd : settings?.freeDailyMicroUsd;
  return { plan, allowanceMicroUsd: typeof value === "number" && value >= 0 ? value : null };
}

/** What the organisation has spent on `day`: settled calls at their cost, open reservations at their worst case. */
export async function usedMicroUsd(db: Db, organisationId: string, day: Date): Promise<number> {
  const rows = await db.llmUsage.groupBy({
    by: ["status"],
    where: { organisationId, day },
    _sum: { reservedMicroUsd: true, costMicroUsd: true },
  });
  let used = 0;
  for (const row of rows) {
    used += row.status === "reserved" ? (row._sum.reservedMicroUsd ?? 0) : (row._sum.costMicroUsd ?? 0);
  }
  return used;
}

function budgetOf(day: Date, plan: LlmPlan, allowance: number | null, used: number): LlmBudget {
  const allowanceMicroUsd = allowance ?? 0;
  return {
    day: dayKey(day),
    plan,
    configured: allowance !== null,
    allowanceMicroUsd,
    usedMicroUsd: used,
    remainingMicroUsd: Math.max(0, allowanceMicroUsd - used),
  };
}

export async function llmBudgetFor(organisationId: string, now: Date = new Date(), db: Db = prisma): Promise<LlmBudget> {
  const day = utcDay(now);
  const [{ plan, allowanceMicroUsd }, used] = await Promise.all([
    organisationAllowance(db, organisationId, now),
    usedMicroUsd(db, organisationId, day),
  ]);
  return budgetOf(day, plan, allowanceMicroUsd, used);
}

/** The budget as the agent API shows it, in dollars. */
export function budgetJson(budget: LlmBudget) {
  return {
    day: budget.day,
    plan: budget.plan,
    allowanceUsd: microToUsd(budget.allowanceMicroUsd),
    usedUsd: microToUsd(budget.usedMicroUsd),
    remainingUsd: microToUsd(budget.remainingMicroUsd),
  };
}

/** Where an organisation's owner upgrades: Settings › Finance › Plan. */
export function llmUpgradeUrl(): string {
  return `${getSiteUrl()}${financeHref("plan")}`;
}

/** What a person or agent is told when the allowance is used up (#llm-budget). */
export function llmBudgetExhaustedMessage(): string {
  return "This organisation is not subscribed to more LLM usage today: its daily LLM allowance is used up. Upgrade to a paid plan for a higher allowance.";
}

export type LlmReservation = {
  id: string;
  organisationId: string;
  model: string;
  reservedMicroUsd: number;
};

export type ReserveResult =
  | { ok: true; reservation: LlmReservation; budget: LlmBudget }
  | { ok: false; reason: "exhausted" | "not_configured"; budget: LlmBudget };

/**
 * Reserve the worst case a call could cost before making it. The check and the reservation happen under one
 * transaction-scoped lock per organisation, so two concurrent calls can't both see the same remaining allowance.
 */
export async function reserveLlmBudget(input: {
  actor: LlmActor;
  purpose: string;
  model: string;
  worstCase: LlmTokens;
  now?: Date;
}): Promise<ReserveResult> {
  const now = input.now ?? new Date();
  const day = utcDay(now);
  const { organisationId } = input.actor;
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`llm-budget:${organisationId}`}, 0))`;
    const [{ plan, allowanceMicroUsd }, rate, used] = await Promise.all([
      organisationAllowance(tx, organisationId, now),
      tx.llmModelRate.findUnique({ where: { model: input.model } }),
      usedMicroUsd(tx, organisationId, day),
    ]);
    const budget = budgetOf(day, plan, allowanceMicroUsd, used);
    if (allowanceMicroUsd === null || !rate) return { ok: false as const, reason: "not_configured" as const, budget };
    const reserve = costMicroUsd(rate, input.worstCase);
    if (used + reserve > allowanceMicroUsd) return { ok: false as const, reason: "exhausted" as const, budget };
    const row = await tx.llmUsage.create({
      data: {
        organisationId,
        day,
        purpose: input.purpose,
        model: input.model,
        userId: input.actor.userId ?? null,
        agentId: input.actor.agentId ?? null,
        status: "reserved",
        reservedMicroUsd: reserve,
        inputUsdPerMillion: rate.inputUsdPerMillion,
        outputUsdPerMillion: rate.outputUsdPerMillion,
      },
      select: { id: true },
    });
    return {
      ok: true as const,
      reservation: { id: row.id, organisationId, model: input.model, reservedMicroUsd: reserve },
      budget: budgetOf(day, plan, allowanceMicroUsd, used + reserve),
    };
  });
}

/**
 * Charge a reservation what the call's usage says, at the price it was reserved at. Settles once. `reportedCostUsd` is
 * what the provider said the call cost, kept beside it for reference (the allowance is charged at the stored price).
 */
export async function settleLlmUsage(
  reservationId: string,
  tokens: LlmTokens,
  now: Date = new Date(),
  reportedCostUsd: number | null = null,
): Promise<number> {
  const row = await prisma.llmUsage.findUnique({
    where: { id: reservationId },
    select: { status: true, costMicroUsd: true, inputUsdPerMillion: true, outputUsdPerMillion: true },
  });
  if (!row) throw new Error(`LLM reservation ${reservationId} not found`);
  if (row.status !== "reserved") return row.costMicroUsd;
  const cost = costMicroUsd(row, tokens);
  await prisma.llmUsage.updateMany({
    where: { id: reservationId, status: "reserved" },
    data: {
      status: "settled",
      inputTokens: Math.max(0, Math.trunc(tokens.inputTokens)),
      outputTokens: Math.max(0, Math.trunc(tokens.outputTokens)),
      costMicroUsd: cost,
      settledAt: now,
      ...(reportedCostUsd !== null && Number.isFinite(reportedCostUsd) && reportedCostUsd >= 0
        ? { reportedCostUsd: new Prisma.Decimal(reportedCostUsd.toFixed(8)) }
        : {}),
    },
  });
  return cost;
}

/** A call that made no usage (it failed before answering): nothing is charged. */
export async function releaseLlmReservation(reservationId: string, now: Date = new Date()): Promise<void> {
  try {
    await prisma.llmUsage.updateMany({
      where: { id: reservationId, status: "reserved" },
      data: { status: "released", costMicroUsd: 0, settledAt: now },
    });
  } catch (error) {
    // The reservation then keeps counting at its worst case for the day: safe, never an overspend.
    logger.error("[llm-budget] releasing a reservation failed", error);
  }
}

/** The ticket a call wrote or judged, once it is saved. */
export async function linkLlmUsageToTicket(db: Db, usageId: string, bugId: string): Promise<void> {
  await db.llmUsage.updateMany({ where: { id: usageId }, data: { bugId } });
}

/** Input tokens a response was billed for, cache reads and writes included, and its output tokens. */
export function usageTokens(usage: {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
} | null | undefined): LlmTokens {
  return {
    inputTokens: (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0),
    outputTokens: usage?.output_tokens ?? 0,
  };
}

export type LlmUsageTotals = { calls: number; inputTokens: number; outputTokens: number; costMicroUsd: number };

export type LlmUsageReport = {
  today: LlmBudget;
  /** Settled calls since `since`, by organisation, person and agent. */
  since: string;
  byPerson: Array<LlmUsageTotals & { userId: string; name: string | null; email: string | null }>;
  byAgent: Array<LlmUsageTotals & { agentId: string; name: string | null }>;
  totalToday: LlmUsageTotals;
  totalRecent: LlmUsageTotals;
};

function totals(row: { _count: { _all: number } | number; _sum: { inputTokens: number | null; outputTokens: number | null; costMicroUsd: number | null } }): LlmUsageTotals {
  return {
    calls: typeof row._count === "number" ? row._count : row._count._all,
    inputTokens: row._sum.inputTokens ?? 0,
    outputTokens: row._sum.outputTokens ?? 0,
    costMicroUsd: row._sum.costMicroUsd ?? 0,
  };
}

const EMPTY: LlmUsageTotals = { calls: 0, inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };

/** What one organisation spent today and over the last `days` days, by person and by agent. */
export async function organisationUsageReport(organisationId: string, now: Date = new Date(), days = 30): Promise<LlmUsageReport> {
  const today = utcDay(now);
  const since = new Date(today.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  const recent = { organisationId, day: { gte: since }, status: "settled" as const };
  const sums = { inputTokens: true, outputTokens: true, costMicroUsd: true } as const;
  const [budget, byUser, byAgent, todayTotal, recentTotal] = await Promise.all([
    llmBudgetFor(organisationId, now),
    prisma.llmUsage.groupBy({ by: ["userId"], where: { ...recent, userId: { not: null } }, _count: { _all: true }, _sum: sums }),
    prisma.llmUsage.groupBy({ by: ["agentId"], where: { ...recent, agentId: { not: null } }, _count: { _all: true }, _sum: sums }),
    prisma.llmUsage.aggregate({ where: { organisationId, day: today, status: "settled" }, _count: { _all: true }, _sum: sums }),
    prisma.llmUsage.aggregate({ where: recent, _count: { _all: true }, _sum: sums }),
  ]);
  const userIds = byUser.map((row) => row.userId).filter((id): id is string => Boolean(id));
  const agentIds = byAgent.map((row) => row.agentId).filter((id): id is string => Boolean(id));
  const [users, agents] = await Promise.all([
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [],
    agentIds.length ? prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } }) : [],
  ]);
  const userById = new Map(users.map((user) => [user.id, user]));
  const agentById = new Map(agents.map((agent) => [agent.id, agent]));
  return {
    today: budget,
    since: dayKey(since),
    byPerson: byUser
      .map((row) => ({ ...totals(row), userId: row.userId as string, name: userById.get(row.userId as string)?.name ?? null, email: userById.get(row.userId as string)?.email ?? null }))
      .sort((a, b) => b.costMicroUsd - a.costMicroUsd),
    byAgent: byAgent
      .map((row) => ({ ...totals(row), agentId: row.agentId as string, name: agentById.get(row.agentId as string)?.name ?? null }))
      .sort((a, b) => b.costMicroUsd - a.costMicroUsd),
    totalToday: todayTotal ? totals(todayTotal) : EMPTY,
    totalRecent: recentTotal ? totals(recentTotal) : EMPTY,
  };
}

/** Every organisation's spend today and over the last `days` days, highest first (super admin). */
export async function siteUsageByOrganisation(now: Date = new Date(), days = 30) {
  const today = utcDay(now);
  const since = new Date(today.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  const sums = { inputTokens: true, outputTokens: true, costMicroUsd: true } as const;
  const [recent, todayRows] = await Promise.all([
    prisma.llmUsage.groupBy({ by: ["organisationId"], where: { day: { gte: since }, status: "settled" }, _count: { _all: true }, _sum: sums }),
    prisma.llmUsage.groupBy({ by: ["organisationId"], where: { day: today, status: "settled" }, _count: { _all: true }, _sum: sums }),
  ]);
  const ids = [...new Set([...recent, ...todayRows].map((row) => row.organisationId))];
  const orgs = ids.length ? await prisma.organisation.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, slug: true } }) : [];
  const orgById = new Map(orgs.map((org) => [org.id, org]));
  const todayById = new Map(todayRows.map((row) => [row.organisationId, totals(row)]));
  return {
    since: dayKey(since),
    rows: recent
      .map((row) => ({
        organisationId: row.organisationId,
        name: orgById.get(row.organisationId)?.name ?? row.organisationId,
        slug: orgById.get(row.organisationId)?.slug ?? null,
        today: todayById.get(row.organisationId) ?? EMPTY,
        recent: totals(row),
      }))
      .sort((a, b) => b.recent.costMicroUsd - a.recent.costMicroUsd),
  };
}
