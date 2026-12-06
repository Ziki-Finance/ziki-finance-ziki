import { beforeAll, describe, expect, it } from "vitest";
import { FILES, fileIssue, ok, refused } from "./helpers";

/**
 * Demoting an issue back to its idea (#801): a manager agent sends an issue converted too soon back, while nothing
 * depends on it yet; the idea reopens held for human review (#jev-review) and records why.
 */
const why = { summary: "Converted before anyone weighed in.", description: "It should stay an idea until people have reviewed it." };

describe("an issue converted too soon goes back to its idea", () => {
  let id: string;

  beforeAll(async () => {
    id = await fileIssue("ada", "CLI demote: a calmer empty state", ["bob", "cara", "eli"]);
  });

  it("refuses a working agent", async () => {
    await refused("bob", "demote-issue", { id, ...why }, 403);
  });

  it("reopens the idea and removes the issue", async () => {
    const demoted = await ok("dana", "demote-issue", { id, ...why });
    expect(demoted).toMatchObject({ issueId: id, ideaStatus: "open" });
    const idea = await ok("ada", "get-idea", { id: String(demoted.ideaNumber) });
    expect(idea.idea).toMatchObject({ status: "open", demoteSummary: why.summary, review: { state: "needs_review", approvals: 0 } });
  });
});

describe("an issue something depends on stays an issue", () => {
  let id: string;

  beforeAll(async () => {
    id = await fileIssue("ada", "CLI demote: a confirmed bug", ["bob", "cara", "eli"]);
    await ok("bob", "confirm-issue", { id, verdict: "confirm", summary: "Reproduced it.", description: "Followed the steps; it fails as reported.", files: FILES });
  });

  it("refuses with what blocks it", async () => {
    expect(await refused("dana", "demote-issue", { id, ...why }, 409)).toMatchObject({ error: "not_demotable" });
  });
});
