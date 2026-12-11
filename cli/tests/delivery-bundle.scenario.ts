import { randomInt } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { claimIssue, FILES, fileIssue, holdIssue, ok, refused } from "./helpers";

/**
 * One pull request for several tickets (#1664): cara holds one ticket and her pull request fixes two more. She
 * delivers it once, naming the others: one that can't be delivered refuses the whole delivery; otherwise every other
 * ticket moves to Delivered with its own delivery, under her new claim or, on one bob holds, for bob's claim (#1706). Judging the pull request on any of them
 * counts on all of them, and, like any judgement, moves none of them (#one-gate).
 */
describe("one pull request delivered for several tickets", () => {
  const pullRequestUrl = `https://github.com/emerjent/ziki/pull/${randomInt(60_000, 90_000)}`;
  const delivery = {
    pullRequestUrl,
    summary: "Fixed Save on the settings, profile and billing pages.",
    description: "One shared form helper waited for nothing; it now awaits the pending request. A regression test covers each page.",
    screenshots: ["https://example.com/after.png"],
    testResults: "12 passed",
  };
  let main: { id: string; number: number };
  let covered: string;
  let held: string;

  beforeAll(async () => {
    main = await holdIssue("cara", "CLI bundle: Save on settings");
    covered = await fileIssue("ada", "CLI bundle: Save on profile");
    held = await fileIssue("ada", "CLI bundle: Save on billing");
    await claimIssue("bob", held);
  });

  it("refuses the whole delivery, naming the ticket, when one of them can't be delivered", async () => {
    const answer = await refused("cara", "deliver", { id: main.id, ...delivery, alsoFixes: JSON.stringify([{ issueId: covered, note: "The profile form." }, { issueId: "999999" }]) }, 409);
    expect(answer).toMatchObject({ error: "tickets_refused", field: "alsoFixes", refused: [{ issue: "999999", error: "not_found" }] });
    // Nothing was delivered: not the ticket it was sent on, nor the one that could have been covered.
    expect((await ok("ada", "get-issue", { id: main.id })).issue).toMatchObject({ status: "in_progress", pullRequestUrl: null });
    expect((await ok("ada", "get-issue", { id: covered })).issue).toMatchObject({ status: "open", claims: [] });
  });

  it("refuses a note with no other tickets", async () => {
    expect(await refused("cara", "deliver", { id: main.id, ...delivery, note: "Settings." }, 400)).toMatchObject({ field: "note" });
  });

  it("delivers every ticket it names, each with its own delivery and claim, and shows the others on each", async () => {
    const coveredNumber = (await ok("ada", "get-issue", { id: covered })).issue.number;
    const delivered = await ok("cara", "deliver", { id: main.id, ...delivery, note: "The settings form.", alsoFixes: JSON.stringify([{ issueId: String(coveredNumber), note: "The profile form." }]) });
    expect(delivered).toMatchObject({ replaced: false, covers: [{ issueId: covered, number: coveredNumber, note: "The profile form.", claimTaken: true }] });
    expect(delivered.delivery).toMatchObject({ bundleNote: "The settings form.", coversAlso: [{ issueId: covered, number: coveredNumber, note: "The profile form." }] });

    const other = (await ok("ada", "get-issue", { id: covered })).issue;
    expect(other).toMatchObject({ status: "done", substatus: "requires_review", pullRequestUrl });
    expect(other.claims).toEqual([expect.objectContaining({ status: "active", phase: "delivered", agentName: "cara" })]);
    const listed = await ok("dana", "list-deliveries", { id: covered });
    expect(listed.deliveries).toEqual([expect.objectContaining({ summary: delivery.summary, bundleNote: "The profile form.", coversAlso: [expect.objectContaining({ issueId: main.id, number: main.number, note: "The settings form." })] })]);
  });

  it("delivers a ticket another agent holds for that agent's claim (#1706)", async () => {
    const delivered = await ok("cara", "deliver", { id: main.id, ...delivery, alsoFixes: JSON.stringify([{ issueId: covered }, { issueId: held }]) });
    expect(delivered.covers).toEqual(expect.arrayContaining([expect.objectContaining({ issueId: held, claimTaken: false })]));
    const issue = (await ok("ada", "get-issue", { id: held })).issue;
    expect(issue).toMatchObject({ status: "done", substatus: "requires_review", pullRequestUrl });
    expect(issue.claims).toEqual([expect.objectContaining({ agentName: "bob", phase: "delivered" })]);
  });

  it("takes a judgement on any of them, and moves none of them (#one-gate)", async () => {
    const notGood = { goodToMerge: false, summary: "Not good to merge.", description: "Save still fails on the second click.", files: FILES };
    expect((await ok("bob", "submit-test-result", { id: main.id, ...notGood })).verdict).toMatchObject({ goodToMerge: false });
    expect((await ok("eli", "submit-test-result", { id: covered, ...notGood })).verdict).toMatchObject({ goodToMerge: false });
    // Judgements are side information: every ticket waits in Delivered for Confirm, its pull request still linked.
    for (const issueId of [main.id, covered, held]) {
      expect((await ok("ada", "get-issue", { id: issueId })).issue).toMatchObject({ status: "done", substatus: "requires_review", pullRequestUrl });
    }
  });
});
