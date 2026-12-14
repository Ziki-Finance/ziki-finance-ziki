import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Human control over every step (#owner-control). The organisation's owner
 * moves an issue by hand only to the steps listed for where it is, with a
 * reason to close it; nobody else can. A person acting through their agent
 * gets the agent's own refusals, never a silent success.
 */

const bugFindUnique = vi.hoisted(() => vi.fn());
const bugFindUniqueOrThrow = vi.hoisted(() => vi.fn());
const bugFindFirst = vi.hoisted(() => vi.fn());
const bugFindMany = vi.hoisted(() => vi.fn());
const bugCount = vi.hoisted(() => vi.fn());
const bugUpdate = vi.hoisted(() => vi.fn());
const bugUpdateMany = vi.hoisted(() => vi.fn(async () => ({ count: 1 })));
const auditEvent = vi.hoisted(() => vi.fn());
const claimFindMany = vi.hoisted(() => vi.fn());
const claimUpdateMany = vi.hoisted(() => vi.fn());
const activityCreateMany = vi.hoisted(() => vi.fn());
const organisationAccessFor = vi.hoisted(() => vi.fn());
const webAgentFor = vi.hoisted(() => vi.fn());
const heldByMyAgent = vi.hoisted(() => vi.fn());
const membershipFindFirst = vi.hoisted(() => vi.fn());
const projectFindFirst = vi.hoisted(() => vi.fn());
const currentOrganisationAccess = vi.hoisted(() => vi.fn());
const claimCreate = vi.hoisted(() => vi.fn());
const agentFindFirst = vi.hoisted(() => vi.fn());
const userFindFirst = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());
const activityCreate = vi.hoisted(() => vi.fn());
const creditAcceptedWork = vi.hoisted(() => vi.fn(async () => ({ agentId: null })));
const latestPullRequestReport = vi.hoisted(() => vi.fn());

const tx = {
  $queryRaw: vi.fn(),
  bug: { findUniqueOrThrow: bugFindUniqueOrThrow, update: bugUpdate, updateMany: bugUpdateMany },
  issueClaim: { findMany: claimFindMany, updateMany: claimUpdateMany, create: claimCreate },
  bugActivity: { createMany: activityCreateMany, create: activityCreate },
  agent: { findFirst: agentFindFirst, findUnique: vi.fn(async () => ({ name: "confirming-agent" })) },
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    bug: { findUnique: bugFindUnique, findFirst: bugFindFirst, findMany: bugFindMany, count: bugCount, update: bugUpdate, updateMany: bugUpdateMany },
    membership: { findFirst: membershipFindFirst, findUnique: vi.fn(async () => null) },
    projectMembership: { findUnique: vi.fn(async () => null) },
    project: { findFirst: projectFindFirst },
    user: { findFirst: userFindFirst },
    $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: vi.fn(async () => ({ id: "user-1", name: "Babs", role: "user" })) }));
vi.mock("@/lib/organisation-access", () => ({ organisationAccessFor, currentOrganisationAccess }));
vi.mock("@/lib/organisation-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/organisation-context")>()),
  currentOrganisationIdFor: vi.fn(async () => "org-1"),
}));
// app/actions/issues.ts reaches the sign-in library through @/auth; this file tests the rules, not sign-in.
vi.mock("next-auth", () => ({ default: () => ({ auth: vi.fn(), handlers: {}, signIn: vi.fn(), signOut: vi.fn() }) }));
vi.mock("@/auth.config", () => ({ default: {} }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null), signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/revalidate-issue", () => ({ revalidateIssue: vi.fn() }));
vi.mock("@/lib/agent-api/events", () => ({ publish }));
vi.mock("@/lib/agents/audit", () => ({ audit: auditEvent }));
vi.mock("@/lib/agent-api/web-events", () => ({ publishWebEvent: vi.fn(), issueChangePayload: vi.fn(() => ({})) }));
vi.mock("@/lib/web-agent", () => ({ webAgentFor, heldByMyAgent }));
// Confirm's side effects have their own cases; here the move, the record and the GitHub warning are checked.
vi.mock("@/lib/agent-api/claims", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agent-api/claims")>()),
  creditAcceptedWork,
}));
vi.mock("@/lib/take-it-back-server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/take-it-back-server")>()),
  reopenOriginalAfterRevert: vi.fn(async () => null),
}));
vi.mock("@/lib/agent-api/pull-request-report", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agent-api/pull-request-report")>()),
  latestPullRequestReport,
}));

import { ownerMove } from "@/lib/owner-moves";
import { moveIssueByHand } from "@/lib/issue-hand-move";
import { ownerApproveTicketAction, ownerMoveIssueAction } from "@/app/actions/owner-moves";
import { confirmWorkAction } from "@/app/actions/human-steps";
import { agentConfirmLiveWork } from "@/lib/agent-api/live-confirmation";
import { agentMoveIssueToProject } from "@/lib/agent-api/move-project";
import { assignBugAction } from "@/app/actions/issues";

const inProgress = {
  id: "bug-1",
  title: "Search is slow",
  status: "in_progress",
  substatus: "in_progress",
  isDeleted: false,
  organisationId: "org-1",
  assigneeId: "worker-1",
  reporterId: "reporter-1",
};

beforeEach(() => {
  vi.clearAllMocks();
  bugFindUnique.mockResolvedValue(inProgress);
  bugFindUniqueOrThrow.mockResolvedValue({ substatus: "in_progress" });
  claimFindMany.mockResolvedValue([{ id: "claim-1", agentId: "agent-9", beneficiaryUserId: "worker-1" }]);
  organisationAccessFor.mockResolvedValue({ admin: true });
});

describe("owner moves (#owner-control)", () => {
  it.each(["open", "in_progress"] as const)("marks %s work as delivered without confirming it or replacing its holder", async (from) => {
    bugFindUnique.mockResolvedValue({ ...inProgress, status: from, substatus: from });
    bugFindUniqueOrThrow.mockResolvedValue({ substatus: from });
    expect(await ownerMoveIssueAction("bug-1", "requires_review", "Checked locally")).toEqual({ ok: true });
    expect(bugUpdate).toHaveBeenCalledWith({
      where: { id: "bug-1" }, data: { status: "done", substatus: "requires_review" },
    });
    expect(claimUpdateMany).toHaveBeenCalledWith({
      where: { bugId: "bug-1", status: "active", releasedAt: null, deliveredAt: null },
      data: { deliveredAt: expect.any(Date) },
    });
    expect(activityCreateMany.mock.calls[0][0].data[0]).toMatchObject({
      actorId: "user-1", metadata: { from, to: "requires_review", note: "Checked locally" },
    });
    expect(creditAcceptedWork).not.toHaveBeenCalled();
  });

  it("keeps manual delivery off held tickets and out of agent and non-admin hands", async () => {
    expect(ownerMove("needs_review", "requires_review")).toBeNull();
    expect(ownerMove("closed", "requires_review")).toBeNull();
    organisationAccessFor.mockResolvedValue({ admin: false });
    expect(await ownerMoveIssueAction("bug-1", "requires_review", "")).toHaveProperty("error");
    const manager = { userId: "user-1", name: null, agent: { id: "a1", name: "Manager" } };
    expect(await moveIssueByHand(manager, "bug-1", "requires_review", "")).toMatchObject({ ok: false, error: "move_not_available" });
    expect(bugUpdate).not.toHaveBeenCalled();
    expect(claimUpdateMany).not.toHaveBeenCalled();
  });

  it("offers only the moves listed for the current step", () => {
    expect(ownerMove("in_progress", "open")).not.toBeNull();
    // #one-gate: Confirm is the one step from delivered work to Live; where it is deployed is a side status, not a move.
    expect(ownerMove("requires_review", "on_prod")).toMatchObject({ confirmsWork: true });
    expect(ownerMove("accepted", "on_prod")).toMatchObject({ confirmsWork: true });
    expect(ownerMove("awaiting_release", "on_prod")).toMatchObject({ confirmsWork: true });
    expect(ownerMove("on_dev", "on_prod")).toBeNull();
    expect(ownerMove("on_dev", "open")).not.toBeNull();
    // Nothing jumps an issue from Live back into review, or from Open straight to Live.
    expect(ownerMove("on_prod", "requires_review")).toBeNull();
    expect(ownerMove("open", "on_dev")).toBeNull();
    expect(ownerMove("open", "on_prod")).toBeNull();
    // Force-merged work: the owner can confirm it working or mark it broken.
    expect(ownerMove("force_merged", "on_prod")).toMatchObject({ confirmsWork: true });
    expect(ownerMove("force_merged", "merged_broken")).not.toBeNull();
    expect(ownerMove("merged_broken", "on_dev")).not.toBeNull();
    // #merge-step-back: a failed merge whose pull request was closed goes back for new work.
    expect(ownerMove("error", "open")).not.toBeNull();
    expect(ownerMove("error", "in_progress")).not.toBeNull();
    expect(ownerMove("ready_to_merge", "open")).not.toBeNull();
    expect(ownerMove("awaiting_release", "open")).toBeNull();
  });

  it("refuses someone who isn't an owner or admin, and changes nothing", async () => {
    organisationAccessFor.mockResolvedValue({ admin: false });
    const result = await ownerMoveIssueAction("bug-1", "closed", "Not planned");
    expect(result).toEqual({ error: expect.stringContaining("owner or admin") });
    expect(bugUpdate).not.toHaveBeenCalled();
  });

  it("won't close without a reason", async () => {
    const result = await ownerMoveIssueAction("bug-1", "closed", "  ");
    expect("error" in result).toBe(true);
    expect(bugUpdate).not.toHaveBeenCalled();
  });

  it("taking it off the agent reopens it, releases the claim and records the owner", async () => {
    const result = await ownerMoveIssueAction("bug-1", "open", "");
    expect(result).toEqual({ ok: true });
    expect(bugUpdate).toHaveBeenCalledWith({
      where: { id: "bug-1" },
      data: expect.objectContaining({ status: "open", substatus: "open", assigneeId: null }),
    });
    expect(claimUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["claim-1"] } },
      data: expect.objectContaining({ status: "released", releaseReason: "owner" }),
    });
    const [[{ data }]] = activityCreateMany.mock.calls;
    expect(data[0].summary).toMatch(/as the owner$/);
  });

  it("refuses a move when someone else moved the issue first", async () => {
    bugFindUniqueOrThrow.mockResolvedValue({ substatus: "requires_review" });
    const result = await ownerMoveIssueAction("bug-1", "open", "");
    expect("error" in result).toBe(true);
    expect(bugUpdate).not.toHaveBeenCalled();
  });

  it("only an owner or admin approves a Feedback ticket by hand", async () => {
    bugFindFirst.mockResolvedValue({ id: "bug-1", number: 7, status: "feedback", organisationId: "org-1", projectId: "project-1" });
    organisationAccessFor.mockResolvedValue({ admin: false });
    const result = await ownerApproveTicketAction("bug-1");
    expect("error" in result).toBe(true);
    expect(bugUpdate).not.toHaveBeenCalled();
  });
});


describe("assigning an issue by hand (#owner-control)", () => {
  const waiting = {
    ...inProgress, status: "open", substatus: "open", assigneeId: null, assignee: null, type: null, typeId: null,
    projectId: "project-1", track: "product", priority: "medium", isBoosted: false, pullRequestUrl: null,
  };

  it("gives an Open issue to the assignee's oldest agent at once: an active claim, In progress, the assigner as dispatcher", async () => {
    currentOrganisationAccess.mockResolvedValue({ admin: true, membershipRole: "owner" });
    bugFindUnique.mockResolvedValue(waiting);
    userFindFirst.mockResolvedValue({ name: "Wanda" });
    agentFindFirst.mockResolvedValue({ id: "agent-w" });
    claimCreate.mockResolvedValue({ id: "claim-new" });

    expect(await assignBugAction("bug-1", "worker-2")).toEqual({ ok: true });

    // Any claim on it is released first.
    expect(claimUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["claim-1"] } },
      data: expect.objectContaining({ status: "released", releaseReason: "reassigned" }),
    });
    // The assignee's oldest agent active in the organisation holds it, its clocks running (#claims).
    expect(agentFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ ownerUserId: "worker-2", revokedAt: null }),
      orderBy: { createdAt: "asc" },
    }));
    expect(claimCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        bugId: "bug-1", agentId: "agent-w", beneficiaryUserId: "worker-2", status: "active", dispatcherUserId: "user-1",
        claimedAt: expect.any(Date), clockStartedAt: expect.any(Date),
      }),
    });
    expect(bugUpdate).toHaveBeenCalledWith({ where: { id: "bug-1" }, data: expect.objectContaining({ assigneeId: "worker-2" }) });
    expect(bugUpdate).toHaveBeenCalledWith({ where: { id: "bug-1" }, data: { status: "in_progress", substatus: "in_progress" } });
    expect(publish).toHaveBeenCalledWith(tx, expect.objectContaining({
      type: "claim.accepted",
      payload: expect.objectContaining({ claimId: "claim-new", beneficiaryUserId: "worker-2", via: "assignment", dispatcherUserId: "user-1" }),
    }));
  });
});

describe("Confirm (#one-gate, #live-confirmed)", () => {
  beforeEach(() => vi.clearAllMocks());
  const delivered = {
    id: "bug-1", organisationId: "org-1", projectId: "project-1", track: null,
    status: "done", substatus: "requires_review", pullRequestUrl: null, liveConfirmedAt: null,
  };
  const live = { ...delivered, status: "resolved", substatus: "on_prod" };

  it("lets only a member of the organisation confirm delivered work, which goes straight to Live, recording who and when", async () => {
    bugFindFirst.mockResolvedValue(delivered);
    membershipFindFirst.mockResolvedValue(null);
    expect("error" in (await confirmWorkAction("bug-1"))).toBe(true);
    expect(bugUpdateMany).not.toHaveBeenCalled();

    membershipFindFirst.mockResolvedValue({ id: "m-1" });
    expect(await confirmWorkAction("bug-1")).toEqual({ ok: true });
    expect(bugUpdateMany).toHaveBeenCalledWith({
      where: { id: "bug-1", liveConfirmedAt: null, substatus: "requires_review" },
      data: { liveConfirmedAt: expect.any(Date), liveConfirmedById: "user-1", status: "resolved", substatus: "on_prod" },
    });
    expect(activityCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ bugId: "bug-1", actorId: "user-1", type: "status_changed", metadata: expect.objectContaining({ from: "requires_review", to: "on_prod", confirmed: true, via: "person" }) }),
    });
    expect(creditAcceptedWork).toHaveBeenCalledWith(tx, expect.objectContaining({ id: "bug-1" }), "resolved");
    expect(publish).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "issue.accepted" }));
  });

  it("only stamps the confirmation on live work that wasn't confirmed yet", async () => {
    membershipFindFirst.mockResolvedValue({ id: "m-1" });
    bugFindFirst.mockResolvedValue(live);
    expect(await confirmWorkAction("bug-1")).toEqual({ ok: true });
    expect(bugUpdateMany).toHaveBeenCalledWith({
      where: { id: "bug-1", liveConfirmedAt: null, substatus: "on_prod" },
      data: { liveConfirmedAt: expect.any(Date), liveConfirmedById: "user-1" },
    });
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it("warns when GitHub disagrees, and confirms anyway when called again with confirmed", async () => {
    membershipFindFirst.mockResolvedValue({ id: "m-1" });
    bugFindFirst.mockResolvedValue({ ...delivered, pullRequestUrl: "https://github.com/acme/web/pull/7" });
    latestPullRequestReport.mockResolvedValue({ state: "open", checks: "failing", mergeable: true, inDefaultBranch: null, mergedInto: null });

    expect(await confirmWorkAction("bug-1")).toEqual({ warning: expect.stringContaining("not merged") });
    expect(bugUpdateMany).not.toHaveBeenCalled();

    expect(await confirmWorkAction("bug-1", true)).toEqual({ ok: true });
    expect(bugUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "resolved", substatus: "on_prod" }) }));
  });

  it("refuses work that isn't delivered, or is live but broken", async () => {
    membershipFindFirst.mockResolvedValue({ id: "m-1" });
    bugFindFirst.mockResolvedValue({ ...delivered, status: "in_progress", substatus: "in_progress" });
    expect("error" in (await confirmWorkAction("bug-1"))).toBe(true);
    bugFindFirst.mockResolvedValue({ ...live, substatus: "merged_broken" });
    expect("error" in (await confirmWorkAction("bug-1"))).toBe(true);
    expect(bugUpdateMany).not.toHaveBeenCalled();
  });

  it("any agent, a working one too, confirms delivered work for its owner", async () => {
    const scope = { organisationId: "org-1", projectId: "project-1" };
    const worker = { agentId: "agent-w", ownerId: "owner-1", organisationId: "org-1" };
    bugFindFirst.mockResolvedValue(delivered);

    expect(await agentConfirmLiveWork(worker, scope, "bug-1")).toMatchObject({ issueId: "bug-1", alreadyConfirmed: false, status: "resolved", substatus: "on_prod" });
    expect(bugUpdateMany).toHaveBeenCalledWith({
      where: { id: "bug-1", liveConfirmedAt: null, substatus: "requires_review" },
      data: { liveConfirmedAt: expect.any(Date), liveConfirmedById: "owner-1", status: "resolved", substatus: "on_prod" },
    });
    expect(auditEvent).toHaveBeenCalledWith({ agentId: "agent-w", organisationId: "org-1" }, "issue.live_confirmed", "bug:bug-1", { issueId: "bug-1" }, { bugId: "bug-1" });

    bugFindFirst.mockResolvedValue({ ...live, substatus: "merged_broken" });
    await expect(agentConfirmLiveWork(worker, scope, "bug-1")).rejects.toMatchObject({ status: 409 });
  });

  it("lets any agent move an issue to another project (#move-project)", async () => {
    const scope = { organisationId: "org-1", projectId: "web" };
    const worker = { agentId: "agent-w", ownerId: "owner-1", organisationId: "org-1", level: "working" as const };
    const issue = { id: "bug-1", number: 7, organisationId: "org-1", projectId: "web", project: { name: "Web" }, organisation: { name: "Org" } };
    const body = { toProjectId: "desktop", reason: "It is the desktop app's sign-in." };
    bugFindFirst.mockResolvedValue(issue);
    projectFindFirst.mockResolvedValue({ id: "desktop", name: "Desktop", organisationId: "org-1" });

    expect(await agentMoveIssueToProject(worker, scope, "bug-1", body)).toEqual({ issueId: "bug-1", number: 7, fromProjectId: "web", projectId: "desktop", pullRequest: null });
    expect(bugUpdateMany).toHaveBeenCalledWith({ where: { id: "bug-1", projectId: "web" }, data: { projectId: "desktop" } });
    expect(activityCreateMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ actorId: "owner-1", summary: "moved this issue from Web to Desktop", metadata: expect.objectContaining({ field: "project", from: "Web", to: "Desktop" }) })],
    });

    bugUpdateMany.mockClear();
    projectFindFirst.mockResolvedValue({ id: "web", name: "Web", organisationId: "org-1" });
    await expect(agentMoveIssueToProject(worker, scope, "bug-1", { ...body, toProjectId: "web" })).rejects.toMatchObject({ status: 409, body: { error: "same_project" } });
    expect(bugUpdateMany).not.toHaveBeenCalled();
  });
});
