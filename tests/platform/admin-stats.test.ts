import { describe, expect, it, vi } from "vitest";
import { runAdminDailyStats, type AdminStatsDb } from "@/lib/admin-stats";

/**
 * #admin-stats: the day's totals are emailed to the admin once per Berlin day, from 17:00 Berlin time. Several
 * containers run the cron every minute, so the day's row is claimed with a conditional update before sending and
 * only the claimer sends. The database is an in-memory double whose reads yield between awaits, so concurrent runs
 * really interleave.
 */

type StatsRow = { day: Date; emailClaimedAt: Date | null; emailedAt: Date | null; users: number; tickets: number };

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function fakeDb() {
  const rows = new Map<number, StatsRow>();
  const db: AdminStatsDb = {
    user: { count: async () => { await tick(); return 7; } },
    bug: { count: async () => { await tick(); return 42; } },
    llmUsage: {
      aggregate: async ({ where }) => {
        await tick();
        return { _sum: where.day ? { costMicroUsd: 1_500_000, inputTokens: 100, outputTokens: 20 } : { costMicroUsd: 9_000_000, inputTokens: 900, outputTokens: 100 } };
      },
    },
    adminDailyStats: {
      findUnique: async ({ where }) => { await tick(); return rows.get(where.day.getTime()) ?? null; },
      upsert: async ({ where, create, update }) => {
        await tick();
        const row = rows.get(where.day.getTime());
        if (row) Object.assign(row, { users: update.users, tickets: update.tickets });
        else rows.set(where.day.getTime(), { day: create.day, users: create.users, tickets: create.tickets, emailClaimedAt: null, emailedAt: null });
      },
      updateMany: async ({ where, data }) => {
        await tick();
        const row = rows.get(where.day.getTime());
        if (!row) return { count: 0 };
        if ("emailClaimedAt" in where && row.emailClaimedAt !== null) return { count: 0 };
        if ("emailedAt" in where && row.emailedAt !== null) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
  };
  return { db, rows };
}

const env = { ADMIN_STATS_EMAIL: "admin@example.com" } as unknown as NodeJS.ProcessEnv;

describe("admin daily stats email", () => {
  it("does nothing before 17:00 Berlin time, in summer and winter", async () => {
    const { db, rows } = fakeDb();
    const send = vi.fn(async () => {});
    // 16:59 Berlin in winter (UTC+1) and in summer (UTC+2).
    expect(await runAdminDailyStats({ db, send, env, now: new Date("2026-12-16T15:59:00Z") })).toEqual({ status: "not_yet" });
    expect(await runAdminDailyStats({ db, send, env, now: new Date("2026-07-16T14:59:00Z") })).toEqual({ status: "not_yet" });
    // 15:30 UTC is 17:30 in Berlin's summer: due.
    expect((await runAdminDailyStats({ db, send, env, now: new Date("2026-07-16T15:30:00Z") })).status).toBe("sent");
    expect(send).toHaveBeenCalledTimes(1);
    expect(rows.size).toBe(1);
  });

  it("records the day's totals and sends them once, to the configured address", async () => {
    const { db, rows } = fakeDb();
    const send = vi.fn(async (_mail: { to: string; subject: string; text: string }) => {});
    const result = await runAdminDailyStats({ db, send, env, now: new Date("2026-12-16T16:00:00Z") });
    expect(result).toEqual({ status: "sent", day: "2026-12-16", to: "admin@example.com" });
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail.text).toContain("Signups (users): 7");
    expect(mail.text).toContain("Tickets: 42");
    expect(mail.text).toContain("AI usage today: $1.50");
    const row = rows.get(new Date("2026-12-16T00:00:00Z").getTime())!;
    expect(row.emailClaimedAt).not.toBeNull();
    expect(row.emailedAt).not.toBeNull();
  });

  it("a second run the same day, a restart or a parallel container sends nothing more", async () => {
    const { db } = fakeDb();
    const send = vi.fn(async () => {});
    const at = (iso: string) => runAdminDailyStats({ db, send, env, now: new Date(iso) });
    const parallel = await Promise.all([at("2026-12-16T16:00:00Z"), at("2026-12-16T16:00:00Z"), at("2026-12-16T16:00:30Z")]);
    expect(parallel.filter((r) => r.status === "sent")).toHaveLength(1);
    expect((await at("2026-12-16T22:59:00Z")).status).toBe("already_sent");
    expect(send).toHaveBeenCalledTimes(1);
    // The next Berlin day sends again.
    expect((await at("2026-12-17T16:01:00Z")).status).toBe("sent");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("a failed send gives the claim back, so the next minute retries", async () => {
    const { db } = fakeDb();
    const send = vi.fn().mockRejectedValueOnce(new Error("SMTP down")).mockResolvedValue(undefined);
    await expect(runAdminDailyStats({ db, send, env, now: new Date("2026-12-16T16:00:00Z") })).rejects.toThrow("SMTP down");
    expect((await runAdminDailyStats({ db, send, env, now: new Date("2026-12-16T16:01:00Z") })).status).toBe("sent");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
