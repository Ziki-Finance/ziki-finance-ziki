import { prisma } from "@/lib/prisma";
import { cleanEnv } from "@/lib/env-clean";
import { sendMail } from "@/lib/mail";
import { zonedParts } from "@/lib/finance/calendar";

/**
 * Admin stats (#admin-stats): once a day, from 17:00 Europe/Berlin time, the platform cron records the day's totals
 * (signups, tickets, settled AI usage) in `AdminDailyStats` and emails them to the admin. It only counts rows: it never
 * calls AI (docs/ai.md).
 *
 * Exactly one email per day, however many containers run the cron and however often they restart: the day's row is
 * claimed with a conditional update (`emailClaimedAt` still empty) before anything is sent, and only the container
 * whose update matched sends. A failed send gives the claim back so the next minute tries again.
 */

export const ADMIN_STATS_TIME_ZONE = "Europe/Berlin";
export const ADMIN_STATS_HOUR = 17;
export const DEFAULT_ADMIN_STATS_EMAIL = "markessien@gmail.com";

export type AdminStats = {
  users: number;
  tickets: number;
  aiCostMicroUsdDay: bigint;
  aiTokensDay: bigint;
  aiCostMicroUsdTotal: bigint;
  aiTokensTotal: bigint;
};

type UsageSum = { _sum: { costMicroUsd: number | null; inputTokens: number | null; outputTokens: number | null } };

/** The part of the Prisma client the job uses. */
export type AdminStatsDb = {
  user: { count: () => Promise<number> };
  bug: { count: (args: { where: { deletedAt: null } }) => Promise<number> };
  llmUsage: {
    aggregate: (args: {
      where: { status: "settled"; day?: Date };
      _sum: { costMicroUsd: true; inputTokens: true; outputTokens: true };
    }) => Promise<UsageSum>;
  };
  adminDailyStats: {
    findUnique: (args: { where: { day: Date }; select: { emailClaimedAt: true } }) => Promise<{ emailClaimedAt: Date | null } | null>;
    upsert: (args: {
      where: { day: Date };
      create: AdminStats & { day: Date; recordedAt: Date };
      update: AdminStats & { recordedAt: Date };
    }) => Promise<unknown>;
    updateMany: (args: {
      where: { day: Date; emailClaimedAt?: null; emailedAt?: null };
      data: { emailClaimedAt?: Date | null; emailedAt?: Date };
    }) => Promise<{ count: number }>;
  };
};

export type AdminStatsResult =
  | { status: "not_yet" }
  | { status: "already_sent"; day: string }
  | { status: "sent"; day: string; to: string };

/** Who gets the email: `ADMIN_STATS_EMAIL`, or the default admin address. */
export function adminStatsRecipient(env: NodeJS.ProcessEnv = process.env): string {
  return cleanEnv(env.ADMIN_STATS_EMAIL) ?? DEFAULT_ADMIN_STATS_EMAIL;
}

async function collectStats(db: AdminStatsDb, day: Date): Promise<AdminStats> {
  const sum = { costMicroUsd: true, inputTokens: true, outputTokens: true } as const;
  const [users, tickets, dayUsage, allUsage] = await Promise.all([
    db.user.count(),
    db.bug.count({ where: { deletedAt: null } }),
    db.llmUsage.aggregate({ where: { status: "settled", day }, _sum: sum }),
    db.llmUsage.aggregate({ where: { status: "settled" }, _sum: sum }),
  ]);
  const tokens = (u: UsageSum) => BigInt(u._sum.inputTokens ?? 0) + BigInt(u._sum.outputTokens ?? 0);
  return {
    users,
    tickets,
    aiCostMicroUsdDay: BigInt(dayUsage._sum.costMicroUsd ?? 0),
    aiTokensDay: tokens(dayUsage),
    aiCostMicroUsdTotal: BigInt(allUsage._sum.costMicroUsd ?? 0),
    aiTokensTotal: tokens(allUsage),
  };
}

function usd(microUsd: bigint): string {
  const cents = (microUsd + BigInt(5_000)) / BigInt(10_000);
  const hundred = BigInt(100);
  return `$${cents / hundred}.${String(cents % hundred).padStart(2, "0")}`;
}

export function adminStatsEmail(date: string, stats: AdminStats): { subject: string; text: string } {
  return {
    subject: `Ziki stats for ${date}`,
    text: [
      `Ziki at ${ADMIN_STATS_HOUR}:00 Berlin time on ${date}`,
      "",
      `Signups (users): ${stats.users}`,
      `Tickets: ${stats.tickets}`,
      "",
      `AI usage today: ${usd(stats.aiCostMicroUsdDay)} (${stats.aiCostMicroUsdDay} micro-USD), ${stats.aiTokensDay} tokens`,
      `AI usage in total: ${usd(stats.aiCostMicroUsdTotal)} (${stats.aiCostMicroUsdTotal} micro-USD), ${stats.aiTokensTotal} tokens`,
      "",
      "AI usage counts settled calls; the day is the UTC day each call was charged to.",
    ].join("\n"),
  };
}

/**
 * Records today's stats and emails them, once per Berlin day, from 17:00 Berlin time. Called every minute by the
 * platform cron; before 17:00, and after the day's email went out, it does nothing.
 */
export async function runAdminDailyStats({
  db = prisma as unknown as AdminStatsDb,
  now = new Date(),
  send = sendMail,
  env = process.env,
}: {
  db?: AdminStatsDb;
  now?: Date;
  send?: typeof sendMail;
  env?: NodeJS.ProcessEnv;
} = {}): Promise<AdminStatsResult> {
  const { date, hour } = zonedParts(now, ADMIN_STATS_TIME_ZONE);
  if (hour < ADMIN_STATS_HOUR) return { status: "not_yet" };
  const day = new Date(`${date}T00:00:00.000Z`);

  const existing = await db.adminDailyStats.findUnique({ where: { day }, select: { emailClaimedAt: true } });
  if (existing?.emailClaimedAt) return { status: "already_sent", day: date };

  const stats = await collectStats(db, day);
  await db.adminDailyStats.upsert({
    where: { day },
    create: { day, ...stats, recordedAt: now },
    update: { ...stats, recordedAt: now },
  });

  // The claim: only one container's update matches the empty claim, and only that one sends.
  const claim = await db.adminDailyStats.updateMany({ where: { day, emailClaimedAt: null }, data: { emailClaimedAt: now } });
  if (claim.count !== 1) return { status: "already_sent", day: date };

  const to = adminStatsRecipient(env);
  try {
    await send({ to, ...adminStatsEmail(date, stats) });
  } catch (err) {
    await db.adminDailyStats.updateMany({ where: { day, emailedAt: null }, data: { emailClaimedAt: null } });
    throw err;
  }
  await db.adminDailyStats.updateMany({ where: { day }, data: { emailedAt: new Date() } });
  return { status: "sent", day: date, to };
}
