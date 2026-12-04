import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { earningsSummary, headerEarnings, parseWeeklyGoal, totalEarned, weeklyGoalState } from "@/lib/earnings";
import { workspaceTotals } from "@/lib/earnings";

/** What counts as earned (#one-payment): the wallet's release rows (and old earnings), never purchases or bonuses. */
const EARNED = { account: "wallet", kind: { in: ["release", "earning"] } };

/** Earnings (#earnings): the header and the Earnings page read the Ziks ledger across every organisation. */
describe("earnings across every project (#earnings, #one-payment)", () => {
  it("adds up what a person was paid for work in every organisation, in Ziks", async () => {
    const aggregate = vi.fn(async ({ where }: { where: { userId: string } }) => ({ _sum: { amount: where.userId === "earner" ? 7400 : null } }));
    expect(await totalEarned({ coinEntry: { aggregate } } as never, "earner")).toBe(7400);
    // No organisation filter: money from every project counts, and only earnings.
    expect(aggregate).toHaveBeenCalledWith({ where: { ...EARNED, userId: "earner" }, _sum: { amount: true } });
  });
});
/** Your own weekly goal (#earnings): what is left, what that needs per day, and only real amounts accepted. */
describe("weekly earnings goal (#earnings)", () => {
  it("works out what is left and what that needs per day for the days left", () => {
    // Thursday: Thursday to Sunday is 4 days left.
    const state = weeklyGoalState(20, 100, new Date("2026-11-05T10:00:00Z"));
    expect(state).toMatchObject({ left: 80, daysLeft: 4, perDay: 20, reached: false });
  });

  it("accepts a positive amount of Ziks, stored as dollars, and refuses anything else", () => {
    expect(parseWeeklyGoal("100,000")).toBe(100);
    expect(parseWeeklyGoal("75,500 Ziks")).toBe(75.5);
    for (const bad of ["0", "-5", "abc", "1.5", "$75", "", null]) expect(parseWeeklyGoal(bad)).toBeNull();
  });
});

/** The header's earnings and Withdraw (#earnings): for people who work on projects, not for those who only post them. */
describe("who sees earnings and Withdraw in the header (#earnings)", () => {
  const db = (paid: boolean, joined: boolean) => ({
    coinEntry: { findFirst: vi.fn(async () => (paid ? { id: "e" } : null)), aggregate: vi.fn(async () => ({ _sum: { amount: 4500 } })) },
    projectMembership: { findFirst: vi.fn(async () => (joined ? { id: "m" } : null)) },
  }) as never;

  it("counts only being paid for work: buying Ziks or the welcome bonus doesn't show it", async () => {
    const d = db(false, false) as unknown as { coinEntry: { findFirst: ReturnType<typeof vi.fn> } };
    await headerEarnings(d as never, "poster");
    expect(d.coinEntry.findFirst.mock.calls[0][0].where).toMatchObject({ account: "wallet", userId: "poster", kind: "release" });
  });

  it("hides it from someone who has never been paid and never joined a project", async () => {
    expect(await headerEarnings(db(false, false), "poster")).toBeNull();
  });

  it("shows someone who joined a project, or was paid, what they earned", async () => {
    expect(await headerEarnings(db(false, true), "joiner")).toBe(4500);
    expect(await headerEarnings(db(true, false), "earner")).toBe(4500);
  });
});

/** Per workspace (#earnings, Chloe's call): the header shows what you earned where you are. */
describe("earnings in one workspace (#earnings)", () => {
  it("adds up only that workspace's issues when one is given, and every one when not", async () => {
    const aggregate = vi.fn(async () => ({ _sum: { amount: 2000 } }));
    await totalEarned({ coinEntry: { aggregate } } as never, "earner", "org-ziki");
    expect(aggregate).toHaveBeenLastCalledWith({ where: { ...EARNED, userId: "earner", bug: { organisationId: "org-ziki" } }, _sum: { amount: true } });
    await totalEarned({ coinEntry: { aggregate } } as never, "earner");
    expect(aggregate).toHaveBeenLastCalledWith({ where: { ...EARNED, userId: "earner" }, _sum: { amount: true } });
  });
});
/** Your earnings (#earnings, Chloe's call): everything, in every workspace and project you're in. */
describe("Your earnings covers everywhere you work", () => {
  it("adds up money from every workspace, with no workspace filter", async () => {
    const db = {
      coinEntry: {
        aggregate: vi.fn(async () => ({ _sum: { amount: 1500 } })),
        groupBy: vi.fn(async () => []),
        findMany: vi.fn(async () => []),
      },
      user: { findUnique: vi.fn(async () => ({ weeklyEarningsGoal: null })) },
      projectMembership: { findMany: vi.fn(async () => [{ projectId: "p-marketing" }]) },
    };
    const summary = await earningsSummary(db as never, "earner");
    expect(db.coinEntry.aggregate).toHaveBeenCalledWith({ where: { ...EARNED, userId: "earner" }, _sum: { amount: true } });
    expect(summary).toMatchObject({ total: 1500, joinedProjects: 1 });
  });
});

/** The earnings page lists what each workspace holds next to the all-workspaces total (#862). */
describe("workspaceTotals", () => {
  it("lists the biggest workspace first and drops empty ones", () => {
    const rows = workspaceTotals([
      { organisationId: "o1", name: "Ziki", total: 82.42 },
      { organisationId: "o2", name: "Zedu", total: 1259.28 },
      { organisationId: "o3", name: "Empty", total: 0 },
    ]);
    expect(rows.map((row) => row.name)).toEqual(["Zedu", "Ziki"]);
  });
  it("keeps a workspace that has only been corrected below zero, and breaks ties by name", () => {
    const rows = workspaceTotals([
      { organisationId: "b", name: "Beta", total: 5 },
      { organisationId: "a", name: "Alpha", total: 5 },
      { organisationId: "c", name: "Gamma", total: -1 },
    ]);
    expect(rows.map((row) => row.name)).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});
