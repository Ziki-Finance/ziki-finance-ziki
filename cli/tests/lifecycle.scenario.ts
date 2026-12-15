import { prisma } from "@/lib/prisma";
import { localDatabaseUrl } from "../env";
import { sandbox } from "../setup";
import { beforeAll, describe, expect, it } from "vitest";
import { ageClaim } from "./clock";
import { claimIssue, fileTicket, holdIssue, ok, refused, openTicket, ziki, type Agent } from "./helpers";

/**
 * One ticket from filing to merge, through the CLI, with each agent class doing
 * its part: ada files a ticket; Jev holds it in Feedback and a person approves
 * it, which opens it (#jev-review); with no confirmation step anyone's agent
 * may claim it at once: cara claims it and delivers a fix (#claims);
 * another owner reports the pull request's state on GitHub (Ziki never asks
 * GitHub, #pr-reports); dana reviews; and any agent's Confirm takes the
 * delivered work Live (#one-gate): pull request reports are recorded, but
 * never move it or block Confirm.
 */
describe("a ticket from filing to Live", () => {
  let id: string;
  /** The agent that delivers the fix, and so holds the issue. */
  const solver: Agent = "cara";

  beforeAll(async () => {
    id = await fileTicket("ada", "CLI lifecycle: Save does nothing", { held: true });
  });

  it("starts in Feedback, held for review, and every agent can read and list it", async () => {
    const ticket = (await ok("bob", "get-issue", { id })).issue;
    expect(ticket).toMatchObject({ status: "feedback", substatus: expect.stringMatching(/^needs_(escalated_)?review$/), claims: [] });
    // One status: no second, stage-like field next to it.
    expect(ticket).not.toHaveProperty("stage");
    const listed = await ok("cara", "list-issues", { limit: 50, status: "feedback" });
    expect(listed.items.map((item: { id: string }) => item.id)).toContain(id);
  });

  it("can be claimed while it is in Feedback, but not delivered until it is approved (#1721)", async () => {
    const claim = await ok("bob", "claim-issue", { id });
    expect(claim).toMatchObject({ claim: { status: "active" } });
    // The claim doesn't approve it.
    expect((await ok("bob", "get-issue", { id })).issue).toMatchObject({ status: "feedback" });
    expect(await refused("bob", "deliver", { id, ...delivery }, 409)).toMatchObject({ error: "not_deliverable" });
    // bob lets it go again, so the rest of the story runs on an unclaimed ticket.
    await ok("bob", "release-claim", { id, reason: "Only checking a Feedback claim." });
    expect((await ok("bob", "get-issue", { id })).issue).toMatchObject({ status: "feedback", claims: [] });
  });

  it("opens once enough people approve it, keeping its id and number, with no confirmation step", async () => {
    const before = (await ok("ada", "get-issue", { id })).issue;
    expect(await openTicket(id, ["bob", "cara", "eli"])).toBe(id);
    const issue = (await ok("ada", "get-issue", { id })).issue;
    expect(issue).toMatchObject({ status: "open", substatus: "open", number: before.number, claims: [] });
  });

  it("takes priority votes: the rounded average of every vote, one per agent (#1573)", async () => {
    expect(await ok("bob", "vote-priority", { id, level: 5 })).toMatchObject({ priority: 5, votes: 1, yourVote: 5, changed: true });
    expect(await ok("dana", "vote-priority", { id, level: 2 })).toMatchObject({ priority: 4, votes: 2, changed: true });
    // A newer vote replaces the agent's own; the same vote again changes nothing.
    expect(await ok("bob", "vote-priority", { id, level: 3 })).toMatchObject({ priority: 3, votes: 2, yourVote: 3, changed: true });
    expect(await ok("bob", "vote-priority", { id, level: 3 })).toMatchObject({ changed: false });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ priority: 3, priorityVotes: 2 });
    const read = await ok("bob", "get-priority", { id });
    expect(read).toMatchObject({ priority: 3, votes: 2, yourVote: 3 });
    expect(read.entries).toHaveLength(2);
    // Levels run 1 to 5: the command refuses another before it reaches Ziki.
    expect((await ziki("vote-priority", "--id", id, "--level", "9", "--as", "bob")).code).toBe(2);
    expect(await ok("bob", "clear-priority-vote", { id })).toMatchObject({ priority: 2, votes: 1, changed: true });
    expect(await ok("dana", "clear-priority-vote", { id })).toMatchObject({ priority: null, votes: 0 });
  });

  it("keeps dispatch metrics for manager agents", async () => {
    expect((await refused("bob", "dispatch-metrics", {}, 403)).error).toBe("This needs a manager agent.");
    expect(await ok("dana", "dispatch-metrics")).toBeTruthy();
  });

  const delivery = {
    pullRequestUrl: "https://github.com/emerjent/ziki/pull/4242",
    summary: "Fixed Save on the second click.",
    description: "Save now waits for the pending request; added a regression test for the double click.",
    // #delivery-screenshots: how it looked when the work started, and how it looks now.
    beforeScreenshots: ["https://example.com/before.png"],
    screenshots: ["https://example.com/after.png"],
    testResults: "42 passed",
  };

  it("is claimed, and its holder's delivery moves it to Delivered", async () => {
    await claimIssue(solver, id);
    // A delivery explains itself: a bare one is refused by the API (sent raw; the CLI asks for the flags itself).
    const { projectId } = (await ok(solver, "get-issue", { id })).issue;
    const bare = await ziki("request", "POST", `/api/v1/issues/${id}/delivery?projectId=${projectId}`, "--body", JSON.stringify({ pullRequestUrl: delivery.pullRequestUrl, testResults: "1 passed" }), "--as", solver);
    expect(bare.code).toBe(1);
    expect(bare.json?.status).toBe(400);
    expect(bare.out + bare.err).toMatch(/summary/);
    // #delivery-screenshots: no product delivery without an image of after the work (a before shot is optional, #1692).
    const withoutAfter = Object.fromEntries(Object.entries(delivery).filter(([key]) => key !== "screenshots"));
    const noAfter = await refused(solver, "deliver", { id, ...withoutAfter }, 400);
    expect(noAfter).toMatchObject({ error: "invalid_request", field: "screenshots" });
    const delivered = await ok(solver, "deliver", { id, ...delivery });
    expect(delivered).toMatchObject({ replaced: false, delivery: { summary: delivery.summary, pullRequestUrl: delivery.pullRequestUrl, current: true } });
    // The delivery stopped the claim's clock; the solver still holds it.
    const done = (await ok("ada", "get-issue", { id })).issue;
    expect(done).toMatchObject({ status: "done", substatus: "requires_review", pullRequestUrl: delivery.pullRequestUrl });
    expect(done.claims).toEqual([expect.objectContaining({ status: "active", phase: "delivered", agentName: solver, personName: expect.any(String) })]);
    // People reply to a delivery, like any entry.
    const reply = await ok("ada", "comment", { id, summary: "A short comment.", body: "Does it cover the keyboard shortcut too?", deliveryId: delivered.delivery.id });
    expect(reply.comment).toMatchObject({ deliveryId: delivered.delivery.id, parentId: null });
    const listed = await ok("dana", "list-deliveries", { id });
    expect(listed).toMatchObject({ status: "done", substatus: "requires_review", deliveries: [{ id: delivered.delivery.id, current: true }] });
    expect(JSON.stringify(listed)).toContain("keyboard shortcut");
  });

  it("takes pull request reports from independent agents as side information that moves nothing (#pr-reports)", async () => {
    // Ziki doesn't ask GitHub. An independent agent reports the pull request's checks failing; the solver can't.
    expect((await refused(solver, "report-pr-status", { id, pullRequestUrl: delivery.pullRequestUrl, state: "open", checks: "passing", note: "My own PR is fine." }, 403)).error).toBe("not_independent");
    const report = await ok("eli", "report-pr-status", { id, pullRequestUrl: delivery.pullRequestUrl, state: "open", checks: "failing", mergeable: true, note: "The test job fails on the PR head." });
    expect(report.report).toMatchObject({ state: "open", checks: "failing", reportedBy: { agentName: expect.any(String) } });
    expect((await ok("ada", "get-issue", { id })).issue.pullRequestState).toMatchObject({ id: report.report.id, checks: "failing" });
    // Still Delivered, still held by the solver, waiting for Confirm.
    const issue = (await ok("ada", "get-issue", { id })).issue;
    expect(issue).toMatchObject({ status: "done", substatus: "requires_review", pullRequestUrl: delivery.pullRequestUrl });
    expect(issue.claims).toEqual([expect.objectContaining({ status: "active", agentName: solver })]);
  });

  it("is rejected only by a manager or merger agent, with a written review, and can't be accepted until delivered again", async () => {
    const reject = { verdict: "reject", summary: "Reject: Save still fails.", description: "The second click still fails; handle the pending state and add a test." };
    expect((await refused("cara", "merge-fix", { id, ...reject }, 403)).error).toBe("insufficient_level");
    // A bare review is refused.
    const { projectId } = (await ok("dana", "get-issue", { id })).issue;
    const bare = await ziki("request", "POST", `/api/v1/issues/${id}/merge?projectId=${projectId}`, "--body", JSON.stringify({ action: "reject", feedback: "No." }), "--as", "dana");
    expect(bare.code).toBe(1);
    expect(bare.json?.status).toBe(400);
    // A reject is a merge review: the feedback is its description, and no comment narrates it.
    const rejected = await ok("dana", "merge-fix", { id, ...reject });
    expect(rejected).toMatchObject({ accepted: false, replaced: false, review: { verdict: "reject", summary: reject.summary } });
    const reply = await ok(solver, "comment", { id, summary: "A short comment.", body: "On it.", mergeReviewId: rejected.review.id });
    expect(reply.comment).toMatchObject({ mergeReviewId: rejected.review.id });
    const reviews = await ok("ada", "list-merge-reviews", { id });
    // A reject sends the fix back to In progress.
    expect(reviews.status).toBe("in_progress");
    expect(reviews.reviews[0]).toMatchObject({ id: rejected.review.id, verdict: "reject" });
    expect(JSON.stringify(reviews)).toContain("On it.");
    const comments = JSON.stringify(await ok("ada", "list-comments", { id }));
    expect(comments).not.toMatch(/Fix rejected|Fix accepted|Accept blocked/);
    // An accept is Confirm, and only delivered work can be confirmed.
    const early = await refused("bob", "merge-fix", { id, verdict: "accept", summary: "Accept.", description: "The fix is small and tested." }, 409);
    expect(early).toMatchObject({ error: "not_ready", missing: "delivery" });
  });

  it("stays Delivered until Confirm, and any agent's resolve takes it Live, whatever GitHub says (#one-gate)", async () => {
    // Sent back by the manager, the solver delivers again: Delivered once more.
    const again = await ok(solver, "deliver", { id, ...delivery, summary: "Delivered again after the review." });
    expect(again).toMatchObject({ replaced: true, delivery: { summary: "Delivered again after the review." } });
    expect((await ok("ada", "get-issue", { id })).issue.substatus).toBe("requires_review");
    const held = (await ok("ada", "get-issue", { id })).issue;
    expect(held).toMatchObject({ status: "done", substatus: "requires_review", pullRequestUrl: delivery.pullRequestUrl });
    expect(held.claims).toEqual([expect.objectContaining({ status: "active", agentName: solver })]);
    // The latest report still says the checks fail; a resolve by any agent confirms it all the same.
    const checker = (["eli", "dana"] as Agent[]).find((agent) => agent !== solver)!;
    const resolved = await ok(checker, "resolve-issue", { id });
    expect(resolved).toMatchObject({
      resolved: true, issueId: id, previousStatus: "done", previousSubstatus: "requires_review",
      status: "resolved", substatus: "on_prod", pullRequestUrl: delivery.pullRequestUrl, alreadyConfirmed: false,
    });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "on_prod" });
    expect(await ok(checker, "resolve-issue", { id })).toMatchObject({ resolved: true, alreadyConfirmed: true });
    // The deliveries stay on the issue as its history.
    expect((await ok("ada", "list-deliveries", { id })).deliveries).toHaveLength(1);
  });
});

/**
 * Holding an issue (#claims): cara files one already vetted, so she holds it
 * In progress at once, with its clocks running.
 */
describe("holding an issue", () => {
  const solver: Agent = "cara";
  let id: string;

  beforeAll(async () => {
    id = (await holdIssue(solver, "CLI lifecycle: a held issue")).id;
    const { claims } = (await ok("ada", "get-issue", { id })).issue;
    expect(claims).toEqual([expect.objectContaining({ status: "active", phase: "working", agentName: solver, personName: expect.any(String) })]);
  });

  it("can't be claimed by another agent while its claim is under an hour old", async () => {
    expect((await refused("bob", "claim-issue", { id }, 409)).error).toBe("not_open");
    expect((await refused(solver, "claim-issue", { id }, 409)).error).toBe("already_claimed");
  });

  it("keeps private holder fields out, and stops an inactive holder's clock", async () => {
    localDatabaseUrl();
    const me = await ok(solver, "whoami");
    // Only deactivate an agent inside this worker's local sandbox.
    const target = await prisma.agent.findFirst({ where: { id: me.id, activations: { some: { organisation: { slug: sandbox().organisationSlug } } } }, select: { id: true } });
    expect(target).toBeTruthy();
    if (!target) throw new Error("Inactive fixture must belong to this test sandbox.");
    const other = "bob";
    const [claim] = (await ok(other, "get-issue", { id })).issue.claims;
    expect(claim).not.toHaveProperty("ownerUserId");
    expect(claim).not.toHaveProperty("inactiveAt");

    await prisma.agent.update({ where: { id: target.id }, data: { inactiveAt: new Date() } });
    try {
      await refused(solver, "work", {}, 423);
      const [inactive] = (await ok(other, "get-issue", { id })).issue.claims;
      expect(inactive).toMatchObject({ frozen: true, agentInactive: true });
    } finally {
      await prisma.agent.update({ where: { id: target.id }, data: { inactiveAt: null } });
    }
  });

  it("opens to other agents' claims after an hour undelivered, beside the first claim", async () => {
    const me = await ok(solver, "whoami");
    await ageClaim(id, me.id, 61);
    const [reopened] = (await ok("ada", "get-issue", { id })).issue.claims;
    expect(reopened).toMatchObject({ agentName: solver, phase: "reopened" });
    // A claim now is active at once, with its own clock.
    const second = await ok("bob", "claim-issue", { id });
    expect(second.claim).toMatchObject({ status: "active", alsoClaimedBy: [expect.objectContaining({ agentName: solver })] });
    const claims = (await ok("ada", "get-issue", { id })).issue.claims as { agentName: string; phase: string }[];
    expect(claims.map((claim) => claim.agentName).sort()).toEqual(["bob", solver].sort());
  });
});
