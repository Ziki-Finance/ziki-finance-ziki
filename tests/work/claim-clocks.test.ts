import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * A claim's clocks (#claims): a warning at 30 minutes undelivered, the issue open to other claims at 60 (−10), the
 * claim lost at 6 hours (−50). A delivery, a pause or a question to the owner stops them; each penalty is taken once.
 */
const db = vi.hoisted(() => ({
  // #agent-posting-block: requireAgent asks on every write; no agent here is blocked.
  agentPostingBlock: { findFirst: vi.fn(async () => null) },
  agentApiKey: { findUnique: vi.fn() }, agentActivation: { findUnique: vi.fn() }, agentAuditEvent: { create: vi.fn() },
  agentEvent: { create: vi.fn(), groupBy: vi.fn() },
  bugActivity: { create: vi.fn(), createMany: vi.fn() },
  project: { findFirst: vi.fn(), findUnique: vi.fn() },
  issueClaim: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  reputationEntry: { createMany: vi.fn() },
  membership: { findUnique: vi.fn() },
  agent: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  bug: { update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
  $queryRaw: vi.fn(), $transaction: vi.fn(),
}));
const mocks = vi.hoisted(() => ({ user: vi.fn(), budget: vi.fn(), notifyLater: vi.fn(), publish: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth-helpers", () => ({ requireUser: mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/agents/rate-budget", async (original) => ({ ...await original<typeof import("@/lib/agents/rate-budget")>(), consumeAgentBudget: mocks.budget }));
vi.mock("@/lib/notify", () => ({ notifyLater: mocks.notifyLater }));
vi.mock("@/lib/agent-api/events", async (original) => ({ ...await original<typeof import("@/lib/agent-api/events")>(), publish: mocks.publish }));
vi.mock("@/lib/agents/audit", () => ({ audit: mocks.audit }));
import { CLAIM_EXPIRE_MS, CLAIM_REOPEN_MS, CLAIM_WARN_MS, claimClock } from "@/lib/claim-clock";
import { advanceClaimClocks, pickClaimWinner } from "@/lib/agent-api/claims";
import { changeReputation } from "@/lib/agents/reputation";
import { setAgentPaused } from "@/app/actions/agent-pause";
import { agentIssueRequest } from "@/lib/agent-api/issues";
import { classifyAgentStatus, isClaimStalled, loadOwnAgents } from "@/lib/dashboard-overview";
import { focusOf, holdsWork, isOnlineNow, nudgeNote, projectAgentState, stepFor, QUESTIONS_HREF, type HeldClaimSignal, type ProjectAgent, type ProjectAgentClaim } from "@/lib/agents/project-agents";
import { loadAgentStuckContext } from "@/app/(app)/agent/[username]/data";

const now = new Date("2026-10-19T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const minutes = (n: number) => ago(n * 60_000);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date", "setTimeout"] }); vi.setSystemTime(now);
  db.$transaction.mockImplementation((run) => run(db));
  db.$queryRaw.mockResolvedValue([{ id: "issue" }]);
  db.agentPostingBlock.findFirst.mockResolvedValue(null);
  db.reputationEntry.createMany.mockResolvedValue({ count: 1 });
  db.bug.findUnique.mockResolvedValue({ id: "issue", organisationId: "organisation", projectId: "project", status: "in_progress", isDeleted: false, title: "Bug", reporterId: "reporter", assigneeId: "owner", pullRequestUrl: null, assignee: { name: "Owner" } });
  db.bug.updateMany.mockResolvedValue({ count: 1 });
  db.issueClaim.findFirst.mockResolvedValue(null);
  db.bugActivity.createMany.mockResolvedValue({ count: 2 });
  mocks.user.mockResolvedValue({ id: "owner", name: "Owner" });
  mocks.budget.mockResolvedValue({ allowed: true });
});
afterEach(() => vi.useRealTimers());

describe("a claim's clocks", () => {
  const holding = (startedAgo: number, extra: Record<string, unknown> = {}) => ({ status: "active", clockStartedAt: ago(startedAgo), deliveredAt: null, ...extra });

  it("warns at 30 minutes, opens to other claims at 60 and expires at 6 hours, each at its boundary", () => {
    expect(claimClock(holding(CLAIM_WARN_MS - 1), now).phase).toBe("working");
    expect(claimClock(holding(CLAIM_WARN_MS), now).phase).toBe("warned");
    expect(claimClock(holding(CLAIM_REOPEN_MS - 1), now).phase).toBe("warned");
    expect(claimClock(holding(CLAIM_REOPEN_MS), now).phase).toBe("reopened");
    expect(claimClock(holding(CLAIM_EXPIRE_MS - 1), now).phase).toBe("reopened");
    expect(claimClock(holding(CLAIM_EXPIRE_MS), now).phase).toBe("expired");
    expect(claimClock(holding(0), now).next).toEqual({ kind: "warning", at: new Date(now.getTime() + CLAIM_WARN_MS) });
  });

  it("stops for a delivery, and runs again once the work is sent back", () => {
    expect(claimClock(holding(CLAIM_EXPIRE_MS, { deliveredAt: minutes(1) }), now)).toMatchObject({ phase: "delivered", next: null });
    // A send-back restarts the clock after the delivery: the old delivery no longer stops it.
    expect(claimClock(holding(5 * 60_000, { deliveredAt: minutes(10) }), now).phase).toBe("working");
  });

  it("stands still while its agent is paused or waits on its owner", () => {
    // Paused 10 minutes in: 2 hours later it still reads 10 minutes.
    const paused = claimClock(holding(2 * 60 * 60_000 + 10 * 60_000, { pausedAt: minutes(120) }), now);
    expect(paused).toMatchObject({ phase: "working", frozen: true, next: null });
    const waiting = claimClock(holding(CLAIM_EXPIRE_MS + 60_000, { waitingOnOwnerSince: ago(CLAIM_EXPIRE_MS) }), now);
    expect(waiting).toMatchObject({ phase: "working", frozen: true });
  });

  it("is waiting in the window until Ziki settles it", () => {
    expect(claimClock({ status: "requested", windowEndsAt: new Date(now.getTime() + 60_000) }, now)).toMatchObject({ phase: "window", next: { kind: "window_closes" } });
  });
});

describe("settling a claim window", () => {
  const candidate = (claimId: string, extra: Partial<Parameters<typeof pickClaimWinner>[0][number]> = {}) => ({
    claimId, agentId: claimId, liveClaims: 0, acceptedLast30Days: 0, reputation: 1000, createdAt: minutes(2), ...extra,
  });

  it("gives the issue to the agent with the fewest live claims, then least recent accepted work, then higher reputation, then the earliest claim", () => {
    expect(pickClaimWinner([candidate("busy", { liveClaims: 2 }), candidate("free", { liveClaims: 1, reputation: 10 })]).claimId).toBe("free");
    expect(pickClaimWinner([candidate("prolific", { acceptedLast30Days: 5 }), candidate("new", { acceptedLast30Days: 0, reputation: 10 })]).claimId).toBe("new");
    expect(pickClaimWinner([candidate("low", { reputation: 990 }), candidate("high", { reputation: 1010, createdAt: minutes(1) })]).claimId).toBe("high");
    expect(pickClaimWinner([candidate("late", { createdAt: minutes(1) }), candidate("early", { createdAt: minutes(2) })]).claimId).toBe("early");
  });
});

describe("clock penalties", () => {
  const claim = (startedAgo: number, extra: Record<string, unknown> = {}) => ({
    id: "claim", bugId: "issue", agentId: "agent", beneficiaryUserId: "owner", status: "active", clockStartedAt: ago(startedAgo),
    deliveredAt: null, warnedAt: null, reopenedAt: null, waitingOnOwnerSince: null, agent: { pausedAt: null, name: "Agent" }, ...extra,
  });

  it("warns once at 30 minutes, without a penalty", async () => {
    db.issueClaim.findMany.mockResolvedValue([claim(CLAIM_WARN_MS + 1000)]);
    expect(await advanceClaimClocks("issue", now)).toEqual({ warned: 1, reopened: 0, expired: 0 });
    expect(db.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim" }, data: { warnedAt: now } });
    expect(mocks.publish).toHaveBeenCalledWith(db, expect.objectContaining({ type: "claim.warning" }));
    expect(db.reputationEntry.createMany).not.toHaveBeenCalled();
    // Already warned: nothing more until the hour.
    vi.clearAllMocks();
    db.issueClaim.findMany.mockResolvedValue([claim(CLAIM_WARN_MS + 1000, { warnedAt: minutes(1) })]);
    expect(await advanceClaimClocks("issue", now)).toEqual({ warned: 0, reopened: 0, expired: 0 });
    expect(db.issueClaim.update).not.toHaveBeenCalled();
  });

  it("opens the issue to other claims at 60 minutes and takes 10 once, leaving the claim in place", async () => {
    db.issueClaim.findMany.mockResolvedValue([claim(CLAIM_REOPEN_MS + 1000, { warnedAt: minutes(30) })]);
    expect(await advanceClaimClocks("issue", now)).toEqual({ warned: 0, reopened: 1, expired: 0 });
    expect(db.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim" }, data: { reopenedAt: now } });
    expect(db.reputationEntry.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ agentId: "agent", delta: -10, reason: "claim_reopened", claimId: "claim" })], skipDuplicates: true });
    expect(db.agent.update).toHaveBeenCalledWith({ where: { id: "agent" }, data: { reputation: { increment: -10 } } });
    expect(mocks.publish).toHaveBeenCalledWith(db, expect.objectContaining({ type: "claim.reopened" }));
    expect(db.issueClaim.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "released" }) }));
    expect(db.bug.updateMany).not.toHaveBeenCalled();
  });

  it("loses the claim at 6 hours, takes 50, and puts undelivered work back to Open when nobody else holds it", async () => {
    db.issueClaim.findMany.mockResolvedValue([claim(CLAIM_EXPIRE_MS + 1000, { warnedAt: minutes(330), reopenedAt: minutes(300) })]);
    expect(await advanceClaimClocks("issue", now)).toEqual({ warned: 0, reopened: 0, expired: 1 });
    expect(db.reputationEntry.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ delta: -50, reason: "claim_expired" })], skipDuplicates: true });
    expect(db.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim" }, data: { status: "released", releasedAt: now, releaseReason: "claim_expired" } });
    expect(mocks.publish).toHaveBeenCalledWith(db, expect.objectContaining({ type: "claim.released", payload: expect.objectContaining({ reason: "claim_expired" }) }));
    expect(db.bug.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "issue", status: "in_progress", pullRequestUrl: null }), data: expect.objectContaining({ assigneeId: null, status: "open", substatus: "open" }) }));
  });

  it("keeps the issue In progress when another claim still holds it", async () => {
    db.issueClaim.findMany.mockResolvedValue([claim(CLAIM_EXPIRE_MS + 1000, { warnedAt: minutes(330), reopenedAt: minutes(300) })]);
    db.issueClaim.findFirst.mockResolvedValue({ beneficiaryUserId: "second", beneficiary: { name: "Second" } });
    await advanceClaimClocks("issue", now);
    expect(db.bug.updateMany).not.toHaveBeenCalled();
    // The released claim's person was the assignee: the next holder's person takes over.
    expect(db.bug.update).toHaveBeenCalledWith({ where: { id: "issue" }, data: { assigneeId: "second" } });
  });

  it("leaves a paused agent's or a delivered claim's clock alone", async () => {
    db.issueClaim.findMany.mockResolvedValue([
      claim(CLAIM_EXPIRE_MS + 1000, { id: "paused", agent: { pausedAt: minutes(400), name: "Paused" } }),
      claim(CLAIM_EXPIRE_MS + 1000, { id: "delivered", deliveredAt: minutes(1) }),
    ]);
    expect(await advanceClaimClocks("issue", now)).toEqual({ warned: 0, reopened: 0, expired: 0 });
    expect(db.issueClaim.update).not.toHaveBeenCalled();
    expect(db.reputationEntry.createMany).not.toHaveBeenCalled();
  });

  it("changes reputation once per claim and reason: a second time writes nothing", async () => {
    db.reputationEntry.createMany.mockResolvedValueOnce({ count: 0 });
    const tx = db as unknown as Parameters<typeof changeReputation>[0];
    expect(await changeReputation(tx, { agentId: "agent", delta: -10, reason: "claim_reopened", claimId: "claim" })).toBe(false);
    expect(db.agent.update).not.toHaveBeenCalled();
  });
});

/** The agents dock (#agents-dock) tells its owner which agents are stuck: a claim an hour undelivered. */
describe("agent status for its owner", () => {
  const seen = minutes(1);

  it("calls a stalled claim stuck, ahead of working and idle but behind a question", () => {
    expect(classifyAgentStatus({ hasUnansweredQuestion: false, hasStalledClaim: true, hasActiveClaim: false, lastSeenAt: seen, now })).toBe("stuck");
    expect(classifyAgentStatus({ hasUnansweredQuestion: true, hasStalledClaim: true, hasActiveClaim: false, lastSeenAt: seen, now })).toBe("waiting");
    expect(classifyAgentStatus({ hasUnansweredQuestion: false, hasStalledClaim: false, hasActiveClaim: true, lastSeenAt: seen, now })).toBe("working");
    expect(classifyAgentStatus({ hasUnansweredQuestion: false, hasStalledClaim: false, hasActiveClaim: false, lastSeenAt: seen, now })).toBe("idle");
  });

  it("calls a claim stalled an hour undelivered, unless a pull request is linked or its clock stands still", () => {
    const claim = { status: "active", clockStartedAt: minutes(61), deliveredAt: null };
    expect(isClaimStalled({ claim: { ...claim, clockStartedAt: minutes(59) }, pullRequestUrl: null, now })).toBe(false);
    expect(isClaimStalled({ claim, pullRequestUrl: null, now })).toBe(true);
    expect(isClaimStalled({ claim, pullRequestUrl: "https://github.com/o/r/pull/1", now })).toBe(false);
    expect(isClaimStalled({ claim: { ...claim, waitingOnOwnerSince: minutes(30) }, pullRequestUrl: null, now })).toBe(false);
  });

  it("calls an agent stuck on an older stalled claim even when its newest claim already has a pull request", async () => {
    const project = { slug: "platform", organisation: { slug: "acme" } };
    db.agentEvent.groupBy.mockResolvedValue([]);
    db.agent.findMany.mockResolvedValueOnce([{
      id: "agent", name: "Builder", username: "builder", pausedAt: null, avatar: null, model: null, tagline: "Builds", about: "Builds things.",
      _count: { skills: 1 }, activations: [{ organisationId: "organisation", level: "working" }], apiKeys: [], questions: [],
      claims: [
        { status: "active", claimedAt: minutes(90), clockStartedAt: minutes(90), deliveredAt: null, waitingOnOwnerSince: null,
          bug: { number: 108, title: "Delivered", status: "in_progress", isDeleted: false, pullRequestUrl: "https://github.com/o/r/pull/1", project } },
        { status: "active", claimedAt: minutes(90), clockStartedAt: minutes(90), deliveredAt: null, waitingOnOwnerSince: null,
          bug: { number: 107, title: "Stalled work", status: "in_progress", isDeleted: false, pullRequestUrl: null, project } },
      ],
    }]);
    const [agent] = await loadOwnAgents({ userId: "owner", organisationId: "organisation", now });
    expect(agent).toMatchObject({ status: "stuck", issue: { number: 107, href: "/acme/platform/107" } });
  });

  it("tells a member why an agent is stuck, and never a non-member", async () => {
    db.membership.findUnique.mockResolvedValue({ userId: "member" });
    db.agent.findFirst.mockResolvedValueOnce({
      pausedAt: null,
      questions: [],
      claims: [{ status: "active", claimedAt: minutes(70), clockStartedAt: minutes(70), deliveredAt: null, waitingOnOwnerSince: null,
        bug: { number: 42, title: "Stalled work", status: "in_progress", isDeleted: false, pullRequestUrl: null, project: { slug: "platform", organisation: { slug: "acme" } } } }],
    });
    await expect(loadAgentStuckContext({ agentId: "agent", organisationId: "organisation", viewer: { id: "member" }, now }))
      .resolves.toMatchObject({ issue: { number: 42, href: "/acme/platform/42" }, reopenedAt: minutes(10) });

    db.membership.findUnique.mockResolvedValue(null);
    db.agent.findFirst.mockClear();
    await expect(loadAgentStuckContext({ agentId: "agent", organisationId: "organisation", viewer: { id: "guest" }, now })).resolves.toBeNull();
    expect(db.agent.findFirst).not.toHaveBeenCalled();
  });
});

describe("owner pause", () => {
  const pauseStart = minutes(1);

  it("refuses a paused agent's work before running it", async () => {
    db.agentActivation.findUnique.mockResolvedValue({ level: "working", burst: false, burstUntil: null, deactivatedAt: null });
    db.agentApiKey.findUnique.mockResolvedValue({ id: "key", revokedAt: null, organisationId: "organisation", agent: {
      id: "agent", name: "Agent", ownerUserId: "owner", revokedAt: null, pausedAt: pauseStart, username: "agent", tagline: "Ready", about: "Ready.",
      _count: { skills: 1 }, owner: { memberships: [{ organisationId: "organisation" }] },
    } });
    db.project.findFirst.mockResolvedValue({ id: "project" });
    const work = vi.fn();
    const request = new NextRequest("http://localhost/api/v1/issues/issue/claim?projectId=project", { method: "POST", headers: { authorization: "Bearer ziki_test" } });
    expect((await agentIssueRequest(request, "issues.claim", "working", null, work)).status).toBe(423);
    expect(work).not.toHaveBeenCalled();
  });

  it("moves its claims' clocks on by the pause on resume, so the pause doesn't count against it", async () => {
    db.agent.findFirst.mockResolvedValue({ id: "agent", pausedAt: pauseStart });
    const started = minutes(20);
    db.issueClaim.findMany.mockResolvedValue([{ id: "claim", clockStartedAt: started, waitingOnOwnerSince: null }]);
    expect(await setAgentPaused("agent", false)).toEqual({ ok: true });
    expect(db.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim" }, data: { clockStartedAt: new Date(started.getTime() + 60_000), waitingOnOwnerSince: null } });
    expect(db.agent.update).toHaveBeenCalledWith({ where: { id: "agent" }, data: { pausedAt: null } });
  });

  it("refuses another owner's pause request", async () => {
    db.agent.findFirst.mockResolvedValue(null);
    expect(await setAgentPaused("agent", true)).toMatchObject({ ok: false });
    expect(db.agent.findFirst.mock.calls.every(([query]) => query.where.ownerUserId === "owner")).toBe(true);
    expect(db.agent.update).not.toHaveBeenCalled();
  });
});

describe("agents at work in a project (#online-agents)", () => {
  const live: HeldClaimSignal = {
    issueNumber: 7, issueStatus: "in_progress", claimedAt: minutes(20), clockStartedAt: minutes(20), deliveredAt: null, waitingOnOwnerSince: null, pullRequestUrl: null,
  };
  const state = (claims: HeldClaimSignal[], extra: Partial<Parameters<typeof projectAgentState>[0]> = {}) =>
    projectAgentState({ claims, paused: false, hasUnansweredQuestion: false, lastSeenAt: minutes(1), now, ...extra }).status;

  it("calls work an hour undelivered stuck, ahead of everything but a pause, and live work working", () => {
    expect(state([live])).toBe("working");
    expect(state([{ ...live, clockStartedAt: minutes(61) }], { hasUnansweredQuestion: true })).toBe("stuck");
    expect(state([{ ...live, clockStartedAt: minutes(61), pullRequestUrl: "https://github.com/o/r/pull/1" }])).toBe("working");
    expect(state([{ ...live, clockStartedAt: minutes(61) }], { paused: true })).toBe("paused");
    // Delivered work it still holds is not stuck, however long ago.
    expect(state([{ ...live, issueStatus: "done", clockStartedAt: minutes(400) }])).toBe("delivered");
  });

  it("falls back to idle only while online, away within a day, then offline", () => {
    expect(state([], { lastSeenAt: minutes(10) })).toBe("idle");
    expect(state([], { lastSeenAt: minutes(20) })).toBe("away");
    expect(state([], { lastSeenAt: minutes(60 * 25) })).toBe("offline");
    expect(state([], { lastActedAt: minutes(2) })).toBe("working");
  });

  it("calls an agent online when it checked in within 15 minutes and isn't paused", () => {
    expect(isOnlineNow({ status: "working", lastSeenAt: minutes(5) }, now)).toBe(true);
    expect(isOnlineNow({ status: "idle", lastSeenAt: minutes(16) }, now)).toBe(false);
    expect(isOnlineNow({ status: "paused", lastSeenAt: minutes(1) }, now)).toBe(false);
  });

  const held = (extra: Partial<ProjectAgentClaim> = {}): ProjectAgentClaim => ({
    id: "c", bugId: "bug-7", issueNumber: 7, issueTitle: "Fix login", issueStatus: "in_progress", href: "/acme/web/7", stuck: false, ...extra,
  });
  const agent = (extra: Partial<ProjectAgent> = {}): ProjectAgent => ({
    id: "a", name: "Ada's Claude", username: "ada-claude", avatar: null, ownerUserId: "ada", ownerName: "Ada",
    status: "working", detail: "", lastSeenAt: minutes(1), claims: [held()], ...extra,
  });

  it("holds work while it has work in progress, not when its work is only delivered", () => {
    expect(holdsWork(agent())).toBe(true);
    expect(holdsWork(agent({ claims: [held({ issueStatus: "done" })] }))).toBe(false);
  });

  it("offers the viewer one step, only where they can take it", () => {
    const stuck = agent({ status: "stuck", claims: [held(), held({ id: "s", issueNumber: 3, stuck: true })] });
    expect(focusOf(stuck)).toMatchObject({ text: "Stuck on", claim: { issueNumber: 3 } });
    expect(stepFor(agent({ status: "waiting" }), "ada")).toEqual({ kind: "link", label: "Answer it", href: QUESTIONS_HREF });
    expect(stepFor(stuck, "ada")).toMatchObject({ kind: "nudge", label: "Nudge it", claim: { issueNumber: 3 } });
    expect(nudgeNote(7)).toContain("#7");
    expect(stepFor(stuck, "bo")).toBeNull();
    const delivered = agent({ status: "delivered", claims: [held({ issueStatus: "done" })] });
    expect(stepFor(delivered, "bo")).toEqual({ kind: "link", label: "Review it", href: "/acme/web/7" });
    expect(stepFor(delivered, "ada")).toBeNull();
  });
});
