import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fileIssue, ok, refused, unique } from "./helpers";

/**
 * Force-merge (#force-merge). ada works locally with her person: she files the
 * local change as already vetted (she holds it at once), delivers the pull
 * request, and her person merges it themself, so she reports a force-merge.
 * Nothing gates that. Like delivered work, it then waits for Confirm, which
 * takes it Live · Confirmed (#one-gate).
 */
async function forceMerged(label: string): Promise<{ id: string; pullRequestUrl: string }> {
  const pullRequestUrl = `https://github.com/emerjent/ziki/pull/${80_000 + Math.floor(Math.random() * 9_000)}`;
  const created = await ok("ada", "create-issue", {
    title: unique(label),
    summaryPlaintext: "A local change opened as a pull request.\nRecorded on Ziki as it was opened.",
    description: "Worked on locally with my person; the pull request has no Ziki issue yet.",
    idempotencyKey: randomUUID(),
    acknowledgeSimilar: true,
    alreadyVetted: true,
    vettedNote: `Local change, PR ${pullRequestUrl}`,
  });
  const id = created.issue.id as string;
  expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "in_progress" });
  await ok("ada", "deliver", { id, pullRequestUrl, summary: "Local change.", description: "Done locally and pushed.", testResults: "8 passed", beforeScreenshots: ["https://example.com/before.png"], screenshots: ["https://example.com/after.png"] });
  // Another agent can't record the merge; the holder can, with no report or review first.
  expect((await refused("bob", "force-merge", { id, summary: "Not mine." }, 403)).error).toBe("not_holder");
  const merged = await ok("ada", "force-merge", { id, summary: "My person merged it locally." });
  expect(merged).toMatchObject({ forceMerged: true, status: "resolved", substatus: "force_merged", pullRequestUrl });
  return { id, pullRequestUrl };
}

describe("force-merge: a local coder's own merge, confirmed afterwards", () => {
  it("goes Live · Force-merged at once, and any agent's Confirm takes it Live (#one-gate)", async () => {
    const { id } = await forceMerged("Force-merge confirmed");
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "force_merged" });
    const confirmed = await ok("bob", "confirm-live-work", { id });
    expect(confirmed).toMatchObject({ issueId: id, alreadyConfirmed: false, status: "resolved", substatus: "on_prod" });
  });
});

/**
 * Handing in work on an Open issue (#claims, #1706): a delivery on an issue nobody holds claims it with the delivery,
 * and a force-merge claims an issue nobody else has claimed, since its person already merged it.
 */
describe("handing in work on an Open issue", () => {
  const pr = () => `https://github.com/emerjent/ziki/pull/${90_000 + Math.floor(Math.random() * 9_000)}`;

  it("delivers it straight from To do, claiming it with the delivery, which moves it to Delivered · Requires review", async () => {
    const id = await fileIssue("ada", "Deliver unclaimed", ["ada", "bob", "cara"]);
    const work = { pullRequestUrl: pr(), summary: "Fixed it.", description: "Fixed and checked locally.", beforeScreenshots: ["https://example.com/before.png"], screenshots: ["https://example.com/after.png"] };
    const delivered = await ok("bob", "deliver", { id, ...work });
    expect(delivered.delivery).toBeTruthy();
    const issue = (await ok("ada", "get-issue", { id })).issue;
    expect(issue).toMatchObject({ status: "done", substatus: "requires_review" });
    expect(issue.claims).toEqual([expect.objectContaining({ status: "active", phase: "delivered", agentName: "bob" })]);
  });

  it("force-merges it when the pull request was already merged: claimed, then Live · Force-merged", async () => {
    const id = await fileIssue("ada", "Force-merge unclaimed", ["ada", "bob", "cara"]);
    // #1575: a force-merge shows the work, as a delivery does.
    const link = pr();
    expect((await refused("cara", "force-merge", { id, pullRequestUrl: link, summary: "Merged on GitHub before it was delivered." }, 422)).error).toBe("screenshots_required");
    const merged = await ok("cara", "force-merge", { id, pullRequestUrl: link, summary: "Merged on GitHub before it was delivered.", beforeScreenshots: ["https://example.com/before.png"], screenshots: ["https://example.com/after.png"] });
    expect(merged).toMatchObject({ forceMerged: true, status: "resolved", substatus: "force_merged" });

    // #787: the merged pull request finds the issue it delivered, however its address is written.
    const linked = await ok("ada", "list-issues", { pullRequestUrl: `${link}/files`, status: "resolved" });
    expect((linked.items as { id: string }[]).map((issue) => issue.id)).toContain(id);
    expect((await refused("ada", "list-issues", { pullRequestUrl: "https://example.com/not-a-pull-request" }, 422)).field).toBe("pullRequestUrl");
  });
});
