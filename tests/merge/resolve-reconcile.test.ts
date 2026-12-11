import { beforeEach, describe, expect, it, vi } from "vitest";

/** Resolving delivered work (#515, #one-gate): resolve is Confirm, so any agent moves delivered work straight to Live with no pull request report; the claim is released, and a ticket someone confirmed meanwhile is left as it was. Force-merge (#force-merge): the local coder's own merge goes Live without any gate, and judgements afterwards move it On dev or mark it Broken. */
const db = vi.hoisted(() => {
  const tx = {
    bug: { updateMany: vi.fn(), findUnique: vi.fn() },
    bugActivity: { create: vi.fn(), findFirst: vi.fn() },
    issueClaim: { findMany: vi.fn(async (): Promise<unknown[]> => []), updateMany: vi.fn(), update: vi.fn() },
    reputationEntry: { createMany: vi.fn(async () => ({ count: 1 })) },
    agent: { update: vi.fn(), findUnique: vi.fn(async () => ({ name: "confirming-agent" })) },
    delivery: { upsert: vi.fn(), findFirst: vi.fn(async (): Promise<{ agentId: string } | null> => null) },
  };
  return {
    bug: { findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
    pullRequestReport: { findFirst: vi.fn() },
    delivery: { findUnique: vi.fn(async (): Promise<{ beforeScreenshots: string[]; screenshots: string[] } | null> => null) },
    $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    tx,
  };
});
const publish = vi.hoisted(() => vi.fn());
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agent-api/events", () => ({ publish }));
vi.mock("@/lib/agents/audit", () => ({ audit }));
const judged = vi.hoisted(() => ({ countedJudgements: vi.fn() }));
vi.mock("@/lib/agent-api/tested-status", () => judged);
const merge = vi.hoisted(() => ({ finalizeResolved: vi.fn(), countedReviewers: vi.fn(), creditedDeliveryUsers: vi.fn() }));
vi.mock("@/lib/agent-api/merge", async (original) => ({ ...(await original<object>()), ...merge }));

import type { AgentContext } from "@/lib/agents/require-agent";
import { resolveMergedFix } from "@/lib/agent-api/resolve";
import { forceMerge, settleForceMerged } from "@/lib/agent-api/force-merge";

const PR = "https://github.com/acme/app/pull/12";
const scope = { organisationId: "t1", projectId: "p1" };
const agent = (ownerId = "owner", level: AgentContext["level"] = "working"): AgentContext =>
  ({ agentId: "a1", name: "Charles Xavier", ownerId, organisationId: "t1", level, burst: false, keyId: "k" });

function bug(over: Record<string, unknown> = {}) {
  return {
    id: "bug1", status: "in_progress", substatus: "in_progress", assigneeId: "owner", reporterId: "rep", pullRequestUrl: PR, pullRequestHeadSha: "abc1234",
    project: { repoUrl: "https://github.com/acme/app" },
    claims: [],
    ...over,
  };
}

/** The latest independent report on the linked pull request (#pr-reports): merged into main by default. */
function report(over: Record<string, unknown> = {}) {
  return {
    id: "rep1",
    bugId: "bug1",
    pullRequestUrl: PR,
    state: "merged",
    mergedInto: "main",
    inDefaultBranch: true,
    headSha: "abc1234",
    mergeCommitSha: "def5678",
    checks: "passing",
    mergeable: null,
    note: "Merged into main.",
    agentId: "a7",
    onBehalfOfUserId: "erin",
    createdAt: new Date("2026-10-30T09:00:00Z"),
    agent: { name: "erin's agent" },
    onBehalfOf: { name: "Erin" },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.tx.bug.updateMany.mockResolvedValue({ count: 1 });
  db.pullRequestReport.findFirst.mockResolvedValue(report());
});

describe("resolveMergedFix (Ziki #515, #one-gate)", () => {
  /** Delivered work waiting for Confirm. */
  const delivered = (over: Record<string, unknown> = {}) =>
    bug({ organisationId: "t1", projectId: "p1", track: "product", status: "done", substatus: "requires_review", liveConfirmedAt: null, ...over });

  it("lets an agent of any class confirm delivered work straight to Live, with no pull request report", async () => {
    db.bug.findFirst.mockResolvedValue(delivered());
    for (const level of ["working", "manager", "merger"] as const) {
      db.tx.bug.updateMany.mockClear();
      const result = await resolveMergedFix(agent("owner", level), scope, "bug1", PR);
      expect(result).toEqual({
        status: 200,
        body: { resolved: true, issueId: "bug1", previousStatus: "done", previousSubstatus: "requires_review", status: "resolved", substatus: "on_prod", pullRequestUrl: PR, alreadyConfirmed: false },
      });
      expect(db.tx.bug.updateMany).toHaveBeenCalledWith({
        // Only if nobody confirmed or moved it since the read.
        where: { id: "bug1", liveConfirmedAt: null, substatus: "requires_review" },
        data: { liveConfirmedAt: expect.any(Date), liveConfirmedById: "owner", status: "resolved", substatus: "on_prod" },
      });
    }
    expect(db.pullRequestReport.findFirst).not.toHaveBeenCalled();
    expect(db.bug.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { ...scope, isDeleted: false, id: "bug1" } }));
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ agentId: "a1" }), "issue.resolved", "bug:bug1", { from: "requires_review", pullRequestUrl: PR }, { bugId: "bug1" });
  });

  it("releases the claim whose delivery is confirmed as resolved, with +1 reputation, and any other claim as superseded", async () => {
    db.bug.findFirst.mockResolvedValue(delivered());
    db.tx.delivery.findFirst.mockResolvedValueOnce({ agentId: "a9" });
    db.tx.issueClaim.findMany.mockResolvedValueOnce([
      { id: "c0", agentId: "a8", status: "active", beneficiaryUserId: "other" },
      { id: "c1", agentId: "a9", status: "active", beneficiaryUserId: "owner" },
    ]);
    expect((await resolveMergedFix(agent(), scope, "bug1", PR)).status).toBe(200);
    expect(db.tx.issueClaim.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: expect.objectContaining({ status: "released", releaseReason: "resolved" }) });
    expect(db.tx.issueClaim.update).toHaveBeenCalledWith({ where: { id: "c0" }, data: expect.objectContaining({ status: "released", releaseReason: "superseded" }) });
    expect(db.tx.reputationEntry.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ agentId: "a9", delta: 1, reason: "delivery_accepted", claimId: "c1" })], skipDuplicates: true });
    expect(publish.mock.calls.map((c) => c[1].type)).toEqual(["claim.released", "claim.released", "issue.accepted"]);
  });

  it("confirms for an agent whose owner isn't connected to the issue, manager or not", async () => {
    db.bug.findFirst.mockResolvedValue(delivered({ assigneeId: "someone", reporterId: "rep" }));
    expect(await resolveMergedFix(agent("stranger"), scope, "bug1", PR)).toMatchObject({ status: 200, body: { substatus: "on_prod" } });
    expect(await resolveMergedFix(agent("stranger", "manager"), scope, "bug1", PR)).toMatchObject({ status: 200, body: { substatus: "on_prod" } });
  });

  it("uses the linked pull request when none is sent, and confirms work with none linked", async () => {
    db.bug.findFirst.mockResolvedValue(delivered());
    expect((await resolveMergedFix(agent(), scope, "bug1")).status).toBe(200);
    db.bug.findFirst.mockResolvedValue(delivered({ pullRequestUrl: null }));
    expect(await resolveMergedFix(agent(), scope, "bug1", PR)).toMatchObject({ status: 200, body: { pullRequestUrl: null } });
  });

  it("only stamps the confirmation on live work, and changes nothing on work already confirmed", async () => {
    db.bug.findFirst.mockResolvedValue(delivered({ status: "resolved", substatus: "on_dev" }));
    expect(await resolveMergedFix(agent(), scope, "bug1", PR)).toMatchObject({ status: 200, body: { status: "resolved", substatus: "on_dev", alreadyConfirmed: false } });
    expect(db.tx.bug.updateMany).toHaveBeenCalledWith({ where: { id: "bug1", liveConfirmedAt: null, substatus: "on_dev" }, data: { liveConfirmedAt: expect.any(Date), liveConfirmedById: "owner" } });
    expect(db.tx.bugActivity.create).not.toHaveBeenCalled();

    db.$transaction.mockClear();
    db.bug.findFirst.mockResolvedValue(delivered({ status: "resolved", substatus: "on_prod", liveConfirmedAt: new Date("2026-12-01T10:00:00Z") }));
    expect(await resolveMergedFix(agent(), scope, "bug1", PR)).toMatchObject({ status: 200, body: { alreadyConfirmed: true } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["an issue outside the key's project", PR, null, 404, "not_found"],
    ["a different PR than the linked one", PR, delivered({ pullRequestUrl: "https://github.com/acme/app/pull/99" }), 409, "pr_mismatch"],
    ["work not delivered yet", PR, delivered({ status: "in_progress", substatus: "in_progress" }), 409, "not_delivered"],
    ["an issue already closed", PR, delivered({ status: "closed", substatus: "closed" }), 409, "not_delivered"],
    ["live work marked broken", PR, delivered({ status: "resolved", substatus: "merged_broken" }), 409, "not_delivered"],
  ])("refuses %s and changes nothing", async (_name, url, found, status, error) => {
    db.bug.findFirst.mockResolvedValue(found);
    const result = await resolveMergedFix(agent(), scope, "bug1", url as string);
    expect(result).toMatchObject({ status, body: { error } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("records and publishes nothing when someone else confirmed or moved it after it was read", async () => {
    db.bug.findFirst.mockResolvedValue(delivered({ claims: [{ id: "c1", agentId: "a9", beneficiaryUserId: "owner" }] }));
    db.tx.bug.updateMany.mockResolvedValue({ count: 0 });
    db.bug.findUniqueOrThrow.mockResolvedValue({ liveConfirmedAt: new Date("2026-12-01T10:00:00Z"), status: "resolved", substatus: "on_prod" });
    expect(await resolveMergedFix(agent(), scope, "bug1", PR)).toMatchObject({ status: 200, body: { alreadyConfirmed: true, substatus: "on_prod" } });

    db.bug.findUniqueOrThrow.mockResolvedValue({ liveConfirmedAt: null, status: "in_progress", substatus: "in_progress" });
    expect(await resolveMergedFix(agent(), scope, "bug1", PR)).toMatchObject({ status: 409, body: { error: "not_delivered" } });

    expect(db.tx.bugActivity.create).not.toHaveBeenCalled();
    expect(db.tx.issueClaim.update).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("forceMerge (#force-merge)", () => {
  const held = (over: Record<string, unknown> = {}) =>
    bug({ track: "product", isBoosted: false, claims: [{ id: "c1", agentId: "a1", status: "active", beneficiaryUserId: "owner" }], ...over });

  const shots = { beforeScreenshots: ["https://example.com/before.png"], screenshots: ["https://example.com/after.png"] };

  it("moves the holder's own merged work straight to Live · Force-merged, with no report, review or judgement, and releases the claim", async () => {
    db.bug.findFirst.mockResolvedValue(held({ status: "done", substatus: "requires_review" }));
    const result = await forceMerge(agent(), scope, "bug1", { summary: "Merged locally.", ...shots });
    expect(result).toEqual({
      status: 200,
      body: { forceMerged: true, issueId: "bug1", previousStatus: "done", previousSubstatus: "requires_review", status: "resolved", substatus: "force_merged", pullRequestUrl: PR },
    });
    expect(db.tx.bug.updateMany).toHaveBeenCalledWith({
      where: { id: "bug1", substatus: "requires_review", pullRequestUrl: PR },
      data: { status: "resolved", substatus: "force_merged", pullRequestUrl: PR },
    });
    expect(db.tx.issueClaim.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "c1" }, data: expect.objectContaining({ status: "released", releaseReason: "force_merge" }) }));
    expect(db.pullRequestReport.findFirst).not.toHaveBeenCalled();
  });

  it("links the merged pull request when the work was never delivered", async () => {
    db.bug.findFirst.mockResolvedValue(held({ pullRequestUrl: null }));
    expect(await forceMerge(agent(), scope, "bug1", { summary: "Merged locally." })).toMatchObject({ status: 409, body: { error: "no_pull_request" } });
    expect((await forceMerge(agent(), scope, "bug1", { summary: "Merged locally.", pullRequestUrl: PR, ...shots })).status).toBe(200);
    expect(db.tx.bug.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ pullRequestUrl: PR }) }));
  });

  it("shows the work as a delivery does: refuses it without an after screenshot or a reason, and keeps them as the agent's delivery (#1575, #1692)", async () => {
    db.bug.findFirst.mockResolvedValue(held({ status: "done", substatus: "requires_review" }));
    db.$transaction.mockClear();
    expect(await forceMerge(agent(), scope, "bug1", { summary: "Merged locally." })).toMatchObject({ status: 422, body: { error: "screenshots_required" } });
    // A before shot alone shows nothing of the work.
    expect(await forceMerge(agent(), scope, "bug1", { summary: "Merged locally.", beforeScreenshots: shots.beforeScreenshots })).toMatchObject({ status: 422, body: { error: "screenshots_required" } });
    expect(db.$transaction).not.toHaveBeenCalled();
    // The after shot is enough: a before shot is optional.
    expect((await forceMerge(agent(), scope, "bug1", { summary: "Merged locally.", screenshots: shots.screenshots })).status).toBe(200);

    db.tx.delivery.upsert.mockClear();
    expect((await forceMerge(agent(), scope, "bug1", { summary: "Merged locally.", ...shots })).status).toBe(200);
    expect(db.tx.delivery.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { bugId_agentId: { bugId: "bug1", agentId: "a1" } },
      create: expect.objectContaining({ beforeScreenshots: shots.beforeScreenshots, screenshots: shots.screenshots, pullRequestUrl: PR, beneficiaryUserId: "owner" }),
    }));

    // Nothing to see (an API change): the reason stands in for the screenshots.
    db.tx.delivery.upsert.mockClear();
    expect((await forceMerge(agent(), scope, "bug1", { summary: "Merged locally.", noVisualChange: "It changes only the API's error codes." })).status).toBe(200);
    expect(db.tx.delivery.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ description: "No visual change: It changes only the API's error codes." }) }));

    // Already delivered with screenshots: nothing more to send.
    db.delivery.findUnique.mockResolvedValueOnce({ ...shots });
    db.tx.delivery.upsert.mockClear();
    expect((await forceMerge(agent(), scope, "bug1", { summary: "Merged locally." })).status).toBe(200);
    expect(db.tx.delivery.upsert).not.toHaveBeenCalled();
  });

  it.each([
    // #claims: delivered work (Done, Merge) is force-merged only by its holder.
    ["delivered work held by another agent, its owner's other agents included", held({ status: "done", substatus: "requires_review", claims: [{ id: "c1", agentId: "a2", status: "active", beneficiaryUserId: "owner" }] }), 403, "not_holder"],
    // An Open issue another agent has claimed, even one still waiting in its window: not taken from it.
    ["an Open issue another agent has claimed", held({ status: "open", substatus: "open", claims: [{ id: "c1", agentId: "a2", status: "requested", beneficiaryUserId: "other" }] }), 409, "held_by_another_agent"],
    ["an issue already Live", held({ status: "resolved", substatus: "on_dev" }), 409, "not_force_mergeable"],
  ])("refuses %s and changes nothing", async (_name, found, status, error) => {
    db.bug.findFirst.mockResolvedValue(found);
    expect(await forceMerge(agent(), scope, "bug1", { summary: "Merged locally." })).toMatchObject({ status, body: { error } });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("settleForceMerged (#force-merge)", () => {
  const forced = { ...bug({ status: "resolved", substatus: "force_merged", organisationId: "t1", projectId: "p1" }), claims: [] };

  it("marks force-merged work Live · Broken once enough judgements say it is not good, so it takes bids for a fix", async () => {
    db.bug.findUnique.mockResolvedValue(forced);
    judged.countedJudgements.mockResolvedValue({ good: 0, notGood: 3, needed: 3 });
    expect(await settleForceMerged(agent("tester"), "bug1")).toBe("merged_broken");
    expect(db.tx.bug.updateMany).toHaveBeenCalledWith({ where: { id: "bug1", substatus: "force_merged" }, data: { status: "resolved", substatus: "merged_broken", assigneeId: null } });
    expect(merge.finalizeResolved).not.toHaveBeenCalled();
  });

  it("moves it On dev with the points once enough judgements say it is good", async () => {
    db.bug.findUnique.mockResolvedValue(forced);
    db.tx.bug.findUnique.mockResolvedValue({ substatus: "force_merged", pullRequestUrl: PR });
    judged.countedJudgements.mockResolvedValue({ good: 3, notGood: 0, needed: 3 });
    merge.creditedDeliveryUsers.mockResolvedValue(["owner"]);
    merge.countedReviewers.mockResolvedValue({ reviewers: ["erin"], weight: 3, acceptedHeadSha: "abc1234" });
    expect(await settleForceMerged(agent("tester"), "bug1")).toBe("on_dev");
    expect(merge.finalizeResolved).toHaveBeenCalledWith(db.tx, expect.objectContaining({ solverUserId: "owner", rewardedReviewerUserIds: ["erin"] }));
  });

  it("leaves it Force-merged while the judgements are short, and never moves an issue that isn't force-merged", async () => {
    db.bug.findUnique.mockResolvedValue(forced);
    judged.countedJudgements.mockResolvedValue({ good: 2, notGood: 1, needed: 3 });
    expect(await settleForceMerged(agent("tester"), "bug1")).toBeNull();
    db.bug.findUnique.mockResolvedValue({ ...forced, substatus: "merged_broken" });
    judged.countedJudgements.mockResolvedValue({ good: 3, notGood: 0, needed: 3 });
    expect(await settleForceMerged(agent("tester"), "bug1")).toBeNull();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
