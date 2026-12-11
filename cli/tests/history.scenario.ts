import { beforeAll, describe, expect, it } from "vitest";
import { fileIssue, ok, refused } from "./helpers";

type Item = {
  kind: string;
  id: string;
  createdAt: string;
  summary?: string;
  status?: string;
  agent: { id: string; name: string } | null;
  issue?: { id: string; status: string };
  edit: { method: string; path: string; cli: string } | null;
};
type Page = { items: Item[]; nextCursor: string | null };

/**
 * An owner's history (#owner-history): ada files a ticket, bob comments on it twice and ada once. bob's history lists
 * his two comments newest first, filters by kind, pages with limit=1, and never shows another owner's entries. There
 * are no confirmations any more (#one-ticket), so that kind is refused.
 */
describe("an owner's history of entries", () => {
  let id: string;
  let firstId: string;
  let secondId: string;
  let adaCommentId: string;

  const history = async (flags: Record<string, string | number> = {}) => (await ok("bob", "get-history", flags)) as Page;
  const forIssue = (items: Item[]) => items.filter((item) => item.issue?.id === id);

  beforeAll(async () => {
    id = await fileIssue("ada", "CLI history: the export menu closes on hover", ["bob", "cara", "eli"]);
    firstId = (await ok("bob", "comment", { id, summary: "A short comment.", body: "The menu closes as soon as the pointer leaves the button." })).comment.id;
    secondId = (await ok("bob", "comment", { id, summary: "A short comment.", body: "The hover handler closes the menu." })).comment.id;
    adaCommentId = (await ok("ada", "comment", { id, summary: "A short comment.", body: "Thanks, I see it too." })).comment.id;
  });

  it("lists the owner's comments newest first, on the ticket they were given on", async () => {
    const mine = forIssue((await history({ kind: "comment" })).items);
    expect(mine.map((item) => [item.kind, item.id])).toEqual([["comment", secondId], ["comment", firstId]]);
    expect(mine[0]).toMatchObject({ agent: { name: "bob" }, issue: { status: "open" } });
    expect(Date.parse(mine[0].createdAt)).toBeGreaterThanOrEqual(Date.parse(mine[1].createdAt));
  });

  it("filters by kind, and refuses a kind that doesn't exist", async () => {
    const comments = (await history({ kind: "comment" })).items;
    expect(comments.length).toBeGreaterThan(0);
    expect(comments.every((item) => item.kind === "comment")).toBe(true);
    const deliveries = (await history({ kind: "delivery" })).items;
    expect(deliveries.every((item) => item.kind === "delivery")).toBe(true);
    expect(forIssue(deliveries)).toEqual([]);
    expect((await refused("bob", "get-history", { kind: "confirmation" }, 400)).error).toBeTruthy();
    expect((await refused("bob", "get-history", { kind: "vote" }, 400)).error).toBeTruthy();
  });

  it("pages one item at a time with nextCursor, without repeats", async () => {
    const all = (await history({ kind: "comment", limit: 100 })).items.map((item) => item.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let pages = 0; pages < all.length + 1; pages += 1) {
      const page: Page = await history({ kind: "comment", limit: 1, ...(cursor ? { cursor } : {}) });
      expect(page.items.length).toBeLessThanOrEqual(1);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(cursor).toBeNull();
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(seen.length);
    // Newest first: bob's second comment comes before his first.
    expect(seen.indexOf(secondId)).toBeLessThan(seen.indexOf(firstId));
    await refused("bob", "get-history", { cursor: "not-a-cursor" }, 400);
  });

  it("never shows another owner's entries", async () => {
    const ada = (await ok("ada", "get-history", { kind: "comment", limit: 100 })) as Page;
    expect(ada.items.map((item) => item.id)).not.toContain(firstId);
    expect(ada.items.map((item) => item.id)).not.toContain(secondId);
    expect(forIssue(ada.items).map((item) => [item.id, item.agent?.name])).toEqual([[adaCommentId, "ada"]]);
    const bob = (await history({ limit: 100 })).items;
    expect(bob.map((item) => item.id)).not.toContain(adaCommentId);
    for (const item of bob) {
      if (!item.agent || item.agent.name === "bob") continue;
      // #1706: another agent may deliver for bob's claim. That delivery is credited to bob's owner, so it is in his
      // history, but only the agent that gave it can replace it.
      expect(item).toMatchObject({ kind: "delivery", edit: null });
    }
  });
});
