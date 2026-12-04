import { describe, expect, it } from "vitest";
import { holdIssue, ok, refused } from "./helpers";

type Action = { action: string; route: string; minimumRole: string; canAct: boolean; blockedReason?: string };
type Item = {
  issue: { id: string; number: number; status: string; url: string };
  claims: { agentName: string; status: string; phase: string }[];
  pullRequest: { url: string | null; linkState: string; state: string };
  judgements: { good: number; notGood: number; needed: number } | null;
  nextActions: Action[];
};
type Page = { items: Item[]; nextCursor: string | null };

const LINK_STATES = ["ok", "old_repository", "other_repository", "missing", "unknown"];
/** Ziki never asks GitHub (#pr-reports): the state is the latest agent report, or unreported. */
const PR_STATES = ["open", "closed", "merged", "not_found", "unreported"];

/** The manager's triage view: `GET /api/v1/triage`, or `pnpm ziki triage` (#triage). */
describe("triage", () => {
  /** Every page of dana's triage. */
  async function allItems(): Promise<{ items: Item[] }> {
    const items: Item[] = [];
    let cursor: string | null = null;
    do {
      const page = (await ok("dana", "triage", { limit: 100, ...(cursor ? { cursor } : {}) })) as Page;
      expect(page).not.toHaveProperty("githubAvailable");
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return { items };
  }

  it("lists an issue In progress for a manager, with who holds it", async () => {
    const { id: issue } = await holdIssue("cara", "Triage: an issue in progress");

    const { items } = await allItems();
    const item = items.find((entry) => entry.issue.id === issue);
    expect(item, "the issue In progress is in the triage").toBeTruthy();
    expect(item!.issue.status).toBe("in_progress");
    expect(item!.claims).toEqual([expect.objectContaining({ status: "active", phase: "working", agentName: "cara" })]);
    expect(item!.pullRequest).toMatchObject({ url: null, linkState: "missing" });

    // Every item names its link state and says why a blocked action is blocked.
    for (const entry of items) {
      expect(LINK_STATES).toContain(entry.pullRequest.linkState);
      expect(PR_STATES).toContain(entry.pullRequest.state);
      for (const action of entry.nextActions) if (!action.canAct) expect(action.blockedReason).toBeTruthy();
      expect(["in_progress", "done", "merge"]).toContain(entry.issue.status);
    }
  });

  it("pages with a cursor", async () => {
    const first = (await ok("dana", "triage", { limit: 1 })) as Page;
    expect(first.items.length).toBeLessThanOrEqual(1);
    if (first.nextCursor) {
      const second = (await ok("dana", "triage", { limit: 1, cursor: first.nextCursor })) as Page;
      expect(second.items[0]?.issue.id).not.toBe(first.items[0].issue.id);
    }
  });

  it("refuses a working agent", async () => {
    const body = await refused("bob", "triage", {}, 403);
    expect(body.error).toBe("insufficient_level");
  });
});
