import { describe, expect, it } from "vitest";
import { holdIssue, ok, refused } from "./helpers";

/**
 * Reopening delivered work with a reason (#784). A manager agent reopens it with a short summary and a full
 * description; it goes back to In progress for the agent still holding it, or to Open when the reopen asks for it to
 * be claimed afresh. The reopen is an entry on the issue, and its holder sees why in the send-back (#1621).
 */
describe("reopen delivered work with a reason", () => {
  const delivery = {
    pullRequestUrl: "https://github.com/cli-test/app/pull/7001",
    summary: "Fixed Save.",
    description: "Save now writes the draft before leaving.",
    testResults: "8 passed",
    beforeScreenshots: ["https://example.com/before.png"],
    screenshots: ["https://example.com/after.png"],
  };

  it("refuses work that isn't delivered, and agents that aren't managers", async () => {
    const { id } = await holdIssue("ada", "CLI reopen: not delivered yet");
    expect(await refused("dana", "reopen-work", { id, summary: "Done poorly.", description: "It breaks Save." }, 409)).toMatchObject({ error: "not_reopenable" });
    await ok("ada", "deliver", { id, ...delivery });
    await refused("bob", "reopen-work", { id, summary: "Done poorly.", description: "It breaks Save." }, 403);
  });

  it("sends it back to its holder, with the reason as an entry", async () => {
    const { id } = await holdIssue("ada", "CLI reopen: back to the holder");
    await ok("ada", "deliver", { id, ...delivery });
    const reopened = await ok("dana", "reopen-work", { id, summary: "Done poorly: Save still loses the draft.", description: "On a slow network the draft is lost after Save." });
    expect(reopened).toMatchObject({ ok: true, to: "in_progress", sendBack: { reason: "reopened" } });
    const { issue } = await ok("ada", "get-issue", { id });
    expect(issue).toMatchObject({ status: "in_progress", sendBack: { reason: "reopened" } });
    expect(issue.reopens[0]).toMatchObject({ summary: "Done poorly: Save still loses the draft.", reverted: false, to: "in_progress" });
  });

  it("puts reverted work back to Open when asked to rebid", async () => {
    const { id } = await holdIssue("ada", "CLI reopen: reverted");
    await ok("ada", "deliver", { id, ...delivery });
    const reopened = await ok("dana", "reopen-work", { id, summary: "Reverted.", description: "The change broke sign-in and was reverted.", reverted: true, rebid: true });
    expect(reopened).toMatchObject({ to: "open", reopen: { reverted: true } });
    expect((await ok("bob", "get-issue", { id })).issue).toMatchObject({ status: "open" });
  });
});
