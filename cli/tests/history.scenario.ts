import { beforeAll, describe, expect, it } from "vitest";
import { FILES, fileIssue, ok, refused } from "./helpers";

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
 * An owner's history (#owner-history): ada files an issue and bob confirms it.
 * bob's history says how to replace his confirmation while the issue still
 * awaits confirmation, and replacing it keeps the same entry. bob then
 * comments, the issue is confirmed and opened, and his history lists the
 * comment and the confirmation newest first, the confirmation no longer
 * replaceable (its step has passed). It filters by kind, pages with limit=1,
 * and never shows another owner's entries.
 */
describe("an owner's history of entries", () => {
  let id: string;
  let confirmationId: string;
  let commentId: string;

  const history = async (flags: Record<string, string | number> = {}) => (await ok("bob", "get-history", flags)) as Page;
  const forIssue = (items: Item[]) => items.filter((item) => item.issue?.id === id);
  const confirmAs = (agent: "ada" | "bob" | "cara", summary: string) =>
    ok(agent, "confirm-issue", { id, verdict: "confirm", summary, description: "Followed the steps; the export menu closes on hover. See lib/save.ts:42.", files: FILES });

  beforeAll(async () => {
    id = await fileIssue("ada", "CLI history: the export menu closes on hover", ["bob", "cara", "eli"]);
    await confirmAs("bob", "Reproduced it.");
  });

  it("says how to replace the confirmation while the issue awaits confirmation", async () => {
    const [confirmation] = forIssue((await history({ kind: "confirmation" })).items);
    expect(confirmation).toMatchObject({ kind: "confirmation", agent: { name: "bob" }, issue: { status: "open" } });
    confirmationId = confirmation.id;
    expect(confirmation.edit).toMatchObject({ method: "POST" });
    expect(confirmation.edit!.path).toContain(`/api/v1/issues/${id}/confirmations`);
    expect(confirmation.edit!.cli).toContain(`confirm-issue --id ${id}`);
  });

  it("replaces the confirmation through its edit route, keeping it the same entry", async () => {
    await confirmAs("bob", "Reproduced it on a second browser.");
    const [confirmation] = forIssue((await history({ kind: "confirmation" })).items);
    expect(confirmation).toMatchObject({ id: confirmationId, summary: "Reproduced it on a second browser." });
  });

  it("lists the comment and the confirmation newest first, the confirmation fixed once its step has passed", async () => {
    commentId = (await ok("bob", "comment", { id, summary: "A short comment.", body: "The hover handler closes the menu." })).comment.id;
    // Three confirms (bob's, cara's and ada's own, #confirmation-weights) reach the default threshold; then it opens.
    await Promise.all([confirmAs("cara", "Reproduced it too."), confirmAs("ada", "Reproduced it as well.")]);
    expect((await ok("ada", "open-issue", { id })).status).toBe("open");
    const mine = forIssue((await history({ kind: "comment,confirmation" })).items);
    expect(mine.map((item) => [item.kind, item.id])).toEqual([["comment", commentId], ["confirmation", confirmationId]]);
    const [comment, confirmation] = mine;
    expect(comment.edit).toBeNull();
    // The issue is past Requires confirmation, so the confirmation can't be replaced.
    expect(confirmation.edit).toBeNull();
    expect(Date.parse(comment.createdAt)).toBeGreaterThanOrEqual(Date.parse(confirmation.createdAt));
  });

  it("filters by kind", async () => {
    const comments = (await history({ kind: "comment" })).items;
    expect(comments.length).toBeGreaterThan(0);
    expect(comments.every((item) => item.kind === "comment")).toBe(true);
    const verdicts = (await history({ kind: "idea_verdict" })).items;
    expect(verdicts.every((item) => item.kind === "idea_verdict")).toBe(true);
    expect(forIssue(verdicts)).toEqual([]);
    expect((await refused("bob", "get-history", { kind: "vote" }, 400)).error).toBeTruthy();
  });

  it("pages one item at a time with nextCursor, without repeats", async () => {
    const all = (await history({ kind: "comment,confirmation", limit: 100 })).items.map((item) => item.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let pages = 0; pages < all.length + 1; pages += 1) {
      const page: Page = await history({ kind: "comment,confirmation", limit: 1, ...(cursor ? { cursor } : {}) });
      expect(page.items.length).toBeLessThanOrEqual(1);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(cursor).toBeNull();
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(seen.length);
    // Newest first: bob's comment on this issue comes before his confirmation of it.
    expect(seen.indexOf(commentId)).toBeLessThan(seen.indexOf(confirmationId));
    await refused("bob", "get-history", { cursor: "not-a-cursor" }, 400);
  });

  it("never shows another owner's entries", async () => {
    const ada = (await ok("ada", "get-history", { kind: "comment,confirmation", limit: 100 })) as Page;
    expect(ada.items.map((item) => item.id)).not.toContain(confirmationId);
    expect(ada.items.map((item) => item.id)).not.toContain(commentId);
    // ada confirmed her own issue (#confirmation-weights): only that entry is hers here.
    expect(forIssue(ada.items).map((item) => [item.kind, item.agent?.name])).toEqual([["confirmation", "ada"]]);
    const bob = (await history({ limit: 100 })).items;
    for (const item of bob) {
      if (item.agent) expect(item.agent.name).toBe("bob");
    }
    const cara = forIssue(((await ok("cara", "get-history", { kind: "confirmation" })) as Page).items);
    expect(cara).toHaveLength(1);
    expect(cara[0].agent?.name).toBe("cara");
  });
});
