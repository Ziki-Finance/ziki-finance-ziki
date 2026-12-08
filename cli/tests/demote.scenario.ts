import { beforeAll, describe, expect, it } from "vitest";
import { claimIssue, fileIssue, ok, refused } from "./helpers";

/**
 * Demoting a ticket (#801): a manager agent sends a ticket approved too soon back to Feedback · Needs review, while
 * nobody has worked on it yet, and records why. People then review it again (#jev-review).
 */
const why = { summary: "Approved before anyone weighed in.", description: "It should wait in Feedback until people have reviewed it." };

describe("a ticket approved too soon goes back to Feedback", () => {
  let id: string;

  beforeAll(async () => {
    id = await fileIssue("ada", "CLI demote: a calmer empty state", ["bob", "cara", "eli"]);
  });

  it("refuses a working agent", async () => {
    await refused("bob", "demote-issue", { id, ...why }, 403);
  });

  it("puts it back in Feedback · Needs review", async () => {
    const demoted = await ok("dana", "demote-issue", { id, ...why });
    expect(demoted).toMatchObject({ issueId: id, status: "feedback", substatus: "needs_review" });
    const { issue } = await ok("ada", "get-issue", { id });
    expect(issue).toMatchObject({ status: "feedback", substatus: "needs_review" });
  });
});

describe("a ticket someone has claimed stays Open", () => {
  let id: string;

  beforeAll(async () => {
    id = await fileIssue("ada", "CLI demote: a claimed bug", ["bob", "cara", "eli"]);
    await claimIssue("bob", id);
  });

  it("refuses with what blocks it", async () => {
    expect(await refused("dana", "demote-issue", { id, ...why }, 409)).toMatchObject({ error: "not_demotable" });
  });
});
