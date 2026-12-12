import { describe, expect, it } from "vitest";
import { deliveredInsteadOfIdle, rankOtherDockAgents } from "@/lib/agents-dock";

const agent = (id: string) => ({ id });

describe("which of other people's agents stand in the bar (#dock-others, #1725)", () => {
  it("puts whoever delivered most in the last 7 days first, then by everything delivered", () => {
    const agents = [agent("a"), agent("b"), agent("c"), agent("d"), agent("e")];
    const lastWeek = new Map([["b", 2], ["c", 6], ["d", 2]]);
    const inAll = new Map([["a", 50], ["b", 3], ["d", 9]]);
    expect(rankOtherDockAgents(agents, lastWeek, inAll).map((a) => a.id)).toEqual(["c", "d", "b"]);
    expect(rankOtherDockAgents(agents, lastWeek, inAll, 5).map((a) => a.id)).toEqual(["c", "d", "b", "a", "e"]);
  });

  it("with no deliveries, ties keep their order", () => {
    const agents = [agent("a"), agent("b"), agent("c")];
    expect(rankOtherDockAgents(agents, new Map(), new Map()).map((a) => a.id)).toEqual(["a", "b", "c"]);
  });
});

describe("an idle agent says what it delivered instead of Idle (#1725)", () => {
  it("says how many tickets it delivered in the last 7 days", () => {
    expect(deliveredInsteadOfIdle({ status: "idle", doneLastWeek: 6 })).toBe("6 delivered");
  });

  it("keeps its status when it never delivered or isn't idle", () => {
    expect(deliveredInsteadOfIdle({ status: "idle", doneLastWeek: 0 })).toBeNull();
    expect(deliveredInsteadOfIdle({ status: "idle" })).toBeNull();
    expect(deliveredInsteadOfIdle({ status: "working", doneLastWeek: 4 })).toBeNull();
    expect(deliveredInsteadOfIdle({ status: "offline", doneLastWeek: 4 })).toBeNull();
  });
});
