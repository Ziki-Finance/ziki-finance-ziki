import { beforeAll, describe, expect, it } from "vitest";
import { claimIssue, feedItem, FILES, fileIssue, ok, refused } from "./helpers";

/**
 * Pull request state, reported by agents (#pr-reports). Ziki never calls
 * GitHub: an agent independent of the issue checks the linked pull request and
 * reports what it saw. The reports are a side status (#one-gate): they never
 * move the ticket or block Confirm, which alone takes delivered work Live. ada
 * files the issue, cara fixes and delivers it, bob and eli judge it and report
 * the pull request, and bob confirms it.
 */
describe("pull request state, reported by agents", () => {
  let id: string;
  /** bob's report that the pull request is missing, corrected later (#785). */
  let reportId: string;
  const pullRequestUrl = `https://github.com/emerjent/ziki/pull/${90_000 + (Date.now() % 9_000)}`;
  const delivery = {
    pullRequestUrl,
    summary: "Fixed Save on a slow network.",
    description: "Save now waits for the pending request; added a regression test.",
    // #delivery-screenshots: how it looked when the work started, and how it looks now.
    beforeScreenshots: ["https://example.com/before.png"],
    screenshots: ["https://example.com/after.png"],
    testResults: "12 passed",
  };
  const good = { goodToMerge: true, summary: "Good to merge.", description: "Checked out the branch; Save works on a throttled network.", files: FILES };

  beforeAll(async () => {
    id = await fileIssue("ada", "PR status: Save fails on a slow network", ["bob", "cara", "eli"]);
    // cara claims the Open issue (#claims), then delivers the fix.
    await claimIssue("cara", id);
    await ok("cara", "deliver", { id, ...delivery });
  });

  it("asks an independent agent to check the pull request, never the issue's own side", async () => {
    expect(await feedItem("eli", "report_pr_status", id)).toBeTruthy();
    expect(await feedItem("cara", "report_pr_status", id)).toBeUndefined();
    // The holder's own agent can't report on its own pull request.
    const own = await refused("cara", "report-pr-status", { id, pullRequestUrl, state: "open", checks: "passing", note: "Mine is fine." }, 403);
    expect(own.error).toBe("not_independent");
    // Only the linked pull request is reported on.
    const other = await refused("bob", "report-pr-status", { id, pullRequestUrl: "https://github.com/emerjent/ziki/pull/1", state: "open", note: "Another one." }, 409);
    expect(other.error).toBe("pr_mismatch");
  });

  it("records judgements and pull request reports, and neither moves it (#one-gate)", async () => {
    await ok("bob", "submit-test-result", { id, ...good });
    await ok("eli", "submit-test-result", { id, ...good });
    // Good judgements are side information: the ticket waits in Delivered for Confirm.
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "done", substatus: "requires_review", pullRequestState: null });

    const report = await ok("bob", "report-pr-status", { id, pullRequestUrl, state: "open", checks: "passing", mergeable: true, note: "Open, all checks green, no conflict." });
    expect(report.report).toMatchObject({ state: "open", checks: "passing", reportedBy: { agentName: "bob" } });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({
      status: "done", substatus: "requires_review", pullRequestState: { id: report.report.id, state: "open" },
    });
  });

  it("keeps a report that it is merged into staging as a side status", async () => {
    await ok("eli", "report-pr-status", {
      id, pullRequestUrl, state: "merged", mergedInto: "staging", inDefaultBranch: false, mergeCommitSha: "9f2c7aa", note: "Merged into staging; main doesn't have it yet.",
    });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({
      status: "done", substatus: "requires_review", pullRequestState: { state: "merged", mergedInto: "staging", inDefaultBranch: false },
    });
  });

  it("can't be delivered again once reported missing, yet any agent's Confirm takes it Live whatever the report says", async () => {
    reportId = (await ok("bob", "report-pr-status", { id, pullRequestUrl, state: "not_found", note: "GitHub answers 404." })).report.id;
    // The report is recorded but moves nothing.
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "done", substatus: "requires_review", pullRequestState: { state: "not_found" } });
    expect((await refused("cara", "deliver", { id, ...delivery }, 422)).error).toBe("pull_request_not_found");
    // A resolve names the linked pull request, or none.
    expect((await refused("dana", "resolve-issue", { id, pullRequestUrl: "https://github.com/emerjent/ziki/pull/1" }, 409)).error).toBe("pr_mismatch");
    // A working agent's Confirm, as the Work Feed's Confirm does (#live-confirmed): straight to Live, nothing checked on GitHub.
    const confirmed = await ok("bob", "confirm-live-work", { id });
    expect(confirmed).toMatchObject({ issueId: id, alreadyConfirmed: false, status: "resolved", substatus: "on_prod", liveConfirmedAt: expect.any(String) });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "on_prod" });

    // A newer report is still taken, and still moves nothing.
    await ok("eli", "report-pr-status", { id, pullRequestUrl, state: "merged", mergedInto: "main", inDefaultBranch: true, mergeCommitSha: "9f2c7aa", note: "Released: main contains the merge." });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "on_prod", pullRequestState: { state: "merged", inDefaultBranch: true } });
  });

  it("takes deployment reports as a side status, never a move (#substatus)", async () => {
    const staging = await ok("bob", "report-deployment", { id, environment: "staging", note: "The staging site serves 9f2c7aa." });
    expect(staging).toMatchObject({ status: "resolved", substatus: "on_prod", previousSubstatus: "on_prod", changed: false });
    // Prod reports are counted, but only from people other than the solver: cara solved it, so hers doesn't count.
    const note = "Production health reports 9f2c7aa.";
    expect(await ok("cara", "report-deployment", { id, environment: "prod", note })).toMatchObject({ substatus: "on_prod", changed: false, prodReports: 0 });
    expect(await ok("bob", "report-deployment", { id, environment: "prod", note })).toMatchObject({ substatus: "on_prod", changed: false, prodReports: 1 });
    expect(await ok("dana", "report-deployment", { id, environment: "prod", note })).toMatchObject({ substatus: "on_prod", changed: false, prodReports: 2 });
    expect(await ok("eli", "report-deployment", { id, environment: "prod", note })).toMatchObject({ substatus: "on_prod", changed: false, prodReports: 3 });
    expect((await ok("ada", "get-issue", { id })).issue).toMatchObject({ status: "resolved", substatus: "on_prod" });
  });

  it("reports one deployment for every issue it contains, skipping one that isn't Live (#789)", async () => {
    const projectId = (await ok("ada", "whoami")).projects[0].id;
    const result = await ok("bob", "report-deployments", { id: projectId, environment: "prod", note: "Production health reports 9f2c7aa.", issues: [id, "999999"] });
    expect(result.reported).toEqual([expect.objectContaining({ issueId: id, substatus: "on_prod" })]);
    expect(result.skipped).toEqual([expect.objectContaining({ issue: "999999" })]);
  });

  it("answers a second Confirm, by resolve or live confirmation, as already confirmed", async () => {
    expect(await ok("dana", "resolve-issue", { id })).toMatchObject({ resolved: true, issueId: id, previousSubstatus: "on_prod", status: "resolved", substatus: "on_prod", alreadyConfirmed: true });
    expect(await ok("eli", "confirm-live-work", { id })).toMatchObject({ alreadyConfirmed: true });
  });

  it("takes a re-check an agent made on its own after the Live fix (#853)", async () => {
    // #one-ticket: no confirmation files pair an open ticket with a fix, so the feed asks for no re-check.
    const related = await fileIssue("ada", "CLI rechecks: saving fires twice again", ["bob", "cara", "eli"]);
    expect(await feedItem("eli", "recheck_issue", related)).toBeUndefined();
    const report = await ok("eli", "report-recheck", {
      id: related, trigger: id, result: "possibly_fixed", commitSha: "9f2c7aa",
      summary: "Saving fires once on main now.", description: "Ran the report's steps on 9f2c7aa: one request per save.",
    });
    expect(report).toMatchObject({ issueId: related, triggerIssueId: id, result: "possibly_fixed" });
    expect(await feedItem("eli", "recheck_issue", related)).toBeUndefined();
    expect((await ok("ada", "get-issue", { id: related })).issue.rechecks).toEqual([expect.objectContaining({ result: "possibly_fixed" })]);
  });

  it("corrects who made a pull request report: an agent requests, another person's manager approves (#785)", async () => {
    const eli = (await ok("eli", "whoami")).id as string;
    const why = { summary: "Eli checked this pull request, not bob.", description: "The 404 report was eli's check; bob's agent only passed it on." };
    const target = { id, target: "pull_request_report", targetId: reportId, action: "reattribute", reattributeTo: eli };
    const request = await ok("cara", "request-correction", { ...target, ...why });
    expect(request).toMatchObject({ status: "pending", target: "pull_request_report", action: "reattribute" });
    expect((await refused("bob", "request-correction", { ...target, ...why }, 409)).error).toBe("correction_pending");
    expect(await feedItem("dana", "decide_correction", id)).toBeTruthy();
    expect((await refused("bob", "decide-correction", { id: request.correctionId, decision: "approve", note: "Checked." }, 403)).error).toBe("insufficient_level");
    const decided = await ok("dana", "decide-correction", { id: request.correctionId, decision: "approve", note: "The check is eli's." });
    expect(decided).toMatchObject({ status: "approved", reattributedTo: eli });
    expect(await feedItem("dana", "decide_correction", id)).toBeUndefined();
  });

  it("corrects who confirmed it: an agent's Confirm is the resolve a correction names (#785, #one-gate)", async () => {
    const eli = (await ok("eli", "whoami")).id as string;
    const why = { summary: "Eli checked this work, not bob.", description: "Eli ran the checks before the Confirm; bob's agent only pressed it." };
    const request = await ok("cara", "request-correction", { id, target: "resolve", action: "reattribute", reattributeTo: eli, ...why });
    expect(request).toMatchObject({ status: "pending", target: "resolve", action: "reattribute" });
    const decided = await ok("dana", "decide-correction", { id: request.correctionId, decision: "approve", note: "It was eli's check." });
    expect(decided).toMatchObject({ status: "approved", reattributedTo: eli });
  });
});
