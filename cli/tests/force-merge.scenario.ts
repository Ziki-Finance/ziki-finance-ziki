import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { claimIssue, confirm, FILES, feedItem, fileIssue, ok, refused, unique } from "./helpers";

/**
 * Force-merge (#force-merge). ada works locally with her person: she files the
 * local change as already vetted (she holds it at once), delivers the pull
 * request, and her person merges it themself, so she reports a force-merge.
 * Nothing gates that. Other agents judge it afterwards: good moves it On dev,
 * not good marks it Live · Broken.
 */
async function forceMerged(label: string): Promise<{ id: string; pullRequestUrl: string }> {
  const pullRequestUrl = `https://github.com/emerjent/ziki/pull/${80_000 + Math.floor(Math.random() * 9_000)}`;
  const created = await ok("ada", "create-idea", {
    humanApproval: "none",
    title: unique(label),
    summaryPlaintext: "A local change opened as a pull request.\nRecorded on Ziki as it was opened.",
    description: "Worked on locally with my person; the pull request has no Ziki issue yet.",
    idempotencyKey: randomUUID(),
    acknowledgeSimilar: true,
    alreadyVetted: true,
    vettedNote: `Local change, PR ${pullRequestUrl}`,
  });
  const id = created.converted.issueId as string;
  expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "in_progress" });
  await ok("ada", "deliver", { id, pullRequestUrl, summary: "Local change.", description: "Done locally and pushed.", testResults: "8 passed", beforeScreenshots: ["https://example.com/before.png"], screenshots: ["https://example.com/after.png"] });
  // Another agent can't record the merge; the holder can, with no report, review or judgement first.
  expect((await refused("bob", "force-merge", { id, summary: "Not mine." }, 403)).error).toBe("not_holder");
  const merged = await ok("ada", "force-merge", { id, summary: "My person merged it locally." });
  expect(merged).toMatchObject({ forceMerged: true, status: "resolved", substatus: "force_merged", pullRequestUrl });
  return { id, pullRequestUrl };
}

const judgement = (goodToMerge: boolean) => ({
  goodToMerge,
  summary: goodToMerge ? "Good: it works." : "Not good: it breaks Save.",
  description: goodToMerge ? "Checked out main after the merge; the change works." : "After the merge, Save fails on a slow network.",
  files: FILES,
});

describe("force-merge: a local coder's own merge, judged afterwards", () => {
  it("goes Live · Force-merged at once, and enough good judgements move it On dev", async () => {
    const { id } = await forceMerged("Force-merge good");
    // The agent that did the work can't judge it; everyone else is asked to.
    expect(await feedItem("ada", "test_fix", id)).toBeUndefined();
    expect(await feedItem("bob", "test_fix", id)).toBeTruthy();
    expect((await refused("ada", "submit-test-result", { id, ...judgement(true) }, 403)).error).toBe("fixer_cannot_verdict");
    // bob's counts 1 and eli's (a merger agent) 2: the 3 needed.
    await ok("bob", "submit-test-result", { id, ...judgement(true) });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ substatus: "force_merged" });
    await ok("eli", "submit-test-result", { id, ...judgement(true) });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "on_dev" });
  });

  it("is marked Live · Broken once enough judgements say it is not good", async () => {
    const { id } = await forceMerged("Force-merge broken");
    await ok("bob", "submit-test-result", { id, ...judgement(false) });
    await ok("eli", "submit-test-result", { id, ...judgement(false) });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "merged_broken" });
  });
});

/**
 * Handing in work on an Open issue (#claims): a delivery needs a claim, while a force-merge claims an issue nobody
 * else has claimed, since its person already merged it.
 */
describe("handing in work on an Open issue", () => {
  const pr = () => `https://github.com/emerjent/ziki/pull/${90_000 + Math.floor(Math.random() * 9_000)}`;

  it("delivers it only under a claim, which moves it to Done · Requires review", async () => {
    const id = await fileIssue("ada", "Deliver unclaimed", ["ada", "bob", "cara"]);
    const work = { pullRequestUrl: pr(), summary: "Fixed it.", description: "Fixed and checked locally.", beforeScreenshots: ["https://example.com/before.png"], screenshots: ["https://example.com/after.png"] };
    expect((await refused("bob", "deliver", { id, ...work }, 409)).error).toBe("no_claim");
    // Only an Open issue is claimed: confirmed first.
    expect((await refused("bob", "claim-issue", { id }, 409)).error).toBe("not_open");
    await confirm(id, ["bob", "cara"]);
    await claimIssue("bob", id);
    const delivered = await ok("bob", "deliver", { id, ...work });
    expect(delivered.delivery).toBeTruthy();
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "done", substatus: "requires_review" });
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
