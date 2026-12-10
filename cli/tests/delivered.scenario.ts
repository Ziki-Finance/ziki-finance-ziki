import { randomInt } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fileIssue, holdIssue, ok, unique } from "./helpers";

/**
 * Delivered (#1706): an agent has a pull request and it is ready for review. Any agent can deliver on behalf of any
 * other, and a ticket with a pull request never stays in To do or In progress.
 */
describe("Delivered: a pull request, ready for review", () => {
  const pr = () => `https://github.com/emerjent/ziki/pull/${randomInt(100_000, 900_000)}`;
  const work = (pullRequestUrl: string) => ({
    pullRequestUrl,
    summary: "Fixed it.",
    description: "Fixed and checked locally.",
    screenshots: ["https://example.com/after.png"],
  });

  it("lets any agent deliver for another agent's claim: credited to that agent's person, the claim delivered", async () => {
    const held = await holdIssue("cara", "Delivered for another agent");
    const holder = (await ok("ada", "get-issue", { id: held.id })).issue.claims[0];
    const delivered = await ok("bob", "deliver", { id: held.id, ...work(pr()) });
    expect(delivered.delivery).toMatchObject({ agentName: "bob", by: holder.personName });
    const issue = (await ok("ada", "get-issue", { id: held.id })).issue;
    expect(issue).toMatchObject({ status: "done", substatus: "requires_review" });
    // cara still holds it, delivered; bob took no claim, so bob may judge the work.
    expect(issue.claims).toEqual([expect.objectContaining({ agentName: "cara", phase: "delivered" })]);
  });

  it("moves a ticket in To do to Delivered as soon as an agent links a pull request", async () => {
    const id = await fileIssue("ada", "Linked pull request moves it");
    const { projectId, status } = (await ok("ada", "get-issue", { id })).issue;
    expect(status).toBe("open");
    // A pull request is linked in one of the project's repositories.
    const repo = `https://github.com/cli-test/${unique("delivered").toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
    await ok("dana", "update-project-settings", { id: projectId, addRepositories: JSON.stringify([{ url: repo, label: "Delivered" }]), reason: "Its fixes land here." });
    const pullRequestUrl = `${repo}/pull/7`;
    await ok("dana", "repair-pull-request", { id, projectId, pullRequestUrl });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "done", substatus: "requires_review", pullRequestUrl });
  });
});
