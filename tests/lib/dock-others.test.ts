import { describe, expect, it } from "vitest";
import { activeIdleLabel, activityGroup, compareInAllAgents, ownDockAgents, rankOtherDockAgents } from "@/lib/agents-dock";

const agent = (id: string) => ({ id });
const HOUR = 3_600_000;

describe("the agents bar's order (#dock-others, #1725)", () => {
  it("puts whoever picked up or delivered in the last 12 hours first, latest first, then the week's work", () => {
    const now = Date.now();
    const agents = [agent("a"), agent("b"), agent("c"), agent("d"), agent("e")];
    const activity = new Map([
      ["a", { recentAt: null, weekScore: 9 }],
      ["b", { recentAt: now - 5 * HOUR, weekScore: 1 }],
      ["c", { recentAt: null, weekScore: 4 }],
      ["d", { recentAt: now - HOUR, weekScore: 0 }],
    ]);
    expect(rankOtherDockAgents(agents, activity, new Map()).map((a) => a.id)).toEqual(["d", "b", "a"]);
    expect(rankOtherDockAgents(agents, activity, new Map(), 5).map((a) => a.id)).toEqual(["d", "b", "a", "c", "e"]);
  });

  it("breaks ties by everything delivered, then keeps the order given", () => {
    const agents = [agent("a"), agent("b"), agent("c")];
    expect(rankOtherDockAgents(agents, new Map(), new Map([["c", 3]])).map((a) => a.id)).toEqual(["c", "a", "b"]);
  });

  it("is inactive in neither group", () => {
    expect(activityGroup({ recentAt: Date.now(), weekScore: 0 })).toBe("recent");
    expect(activityGroup({ recentAt: null, weekScore: 2 })).toBe("week");
    expect(activityGroup({ recentAt: null, weekScore: 0 })).toBe("inactive");
    expect(activityGroup(undefined)).toBe("inactive");
  });
});

describe("your own agents in the bar (#1725)", () => {
  it("leaves out the ones you aren't using while one is active", () => {
    const used = { id: "used", status: "idle", recentAt: null, weekScore: 3 };
    const unused = { id: "unused", status: "idle", recentAt: null, weekScore: 0 };
    expect(ownDockAgents([unused, used]).map((a) => a.id)).toEqual(["used"]);
  });

  it("keeps one that needs you first, and shows them all when none is active", () => {
    const asking = { id: "asking", status: "waiting", weekScore: 0 };
    const used = { id: "used", status: "working", weekScore: 1 };
    expect(ownDockAgents([used, asking]).map((a) => a.id)).toEqual(["asking", "used"]);
    const quiet = [{ id: "x", status: "idle" }, { id: "y", status: "offline" }];
    expect(ownDockAgents(quiet).map((a) => a.id)).toEqual(["x", "y"]);
  });
});

describe("what an idle agent says (#1725)", () => {
  it("an active one says what it delivered, or Active", () => {
    expect(activeIdleLabel({ status: "idle", doneLastWeek: 6, weekScore: 6 })).toBe("6 delivered");
    expect(activeIdleLabel({ status: "idle", doneLastWeek: 0, recentAt: Date.now() })).toBe("Active");
  });

  it("an inactive one, or one that isn't idle, keeps its status", () => {
    expect(activeIdleLabel({ status: "idle", doneLastWeek: 0, weekScore: 0 })).toBeNull();
    expect(activeIdleLabel({ status: "working", doneLastWeek: 4, weekScore: 4 })).toBeNull();
  });
});

describe("All agents' order", () => {
  const row = (name: string, status: string, deliveredLastWeek: number, deliveredInAll: number, inProgress = 0) =>
    ({ id: name, name, status, deliveredInAll, activity: { recentAt: null, deliveredLastWeek, weekScore: deliveredLastWeek + inProgress } });

  it("puts those at work first by their last 7 days, then everyone else by what each delivered in all", () => {
    const rows = [
      row("offline-most", "offline", 0, 500),
      row("idle-nothing", "idle", 0, 80),
      row("holding", "working", 0, 2, 1),
      row("offline-this-week", "offline", 3, 100),
      row("busy", "idle", 9, 12),
      row("steady", "working", 4, 300, 1),
      row("none-b", "offline", 0, 0),
      row("none-a", "offline", 0, 0),
    ];
    expect(rows.sort(compareInAllAgents).map((r) => r.name)).toEqual(
      ["busy", "steady", "holding", "offline-most", "offline-this-week", "idle-nothing", "none-a", "none-b"],
    );
  });
});
