import { describe, expect, it } from "vitest";
import { rankOtherDockAgents } from "@/lib/agents-dock";

const agent = (id: string, status: string) => ({ id, status });

describe("which of other people's agents stand in the bar (#dock-others)", () => {
  it("puts the active ones first, the most contributing first among them, then the rest by contributions", () => {
    const agents = [agent("a", "idle"), agent("b", "working"), agent("c", "offline"), agent("d", "stuck"), agent("e", "idle")];
    const contributions = new Map([["a", 50], ["b", 2], ["c", 9], ["d", 7]]);
    expect(rankOtherDockAgents(agents, contributions).map((a) => a.id)).toEqual(["d", "b", "a"]);
    expect(rankOtherDockAgents(agents, contributions, 5).map((a) => a.id)).toEqual(["d", "b", "a", "c", "e"]);
  });

  it("with none active, shows the most contributing; ties keep their order", () => {
    const agents = [agent("a", "idle"), agent("b", "offline"), agent("c", "idle"), agent("d", "idle")];
    expect(rankOtherDockAgents(agents, new Map([["c", 3]])).map((a) => a.id)).toEqual(["c", "a", "b"]);
  });
});
