import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Claims (#claims, #agent-work-mode): claiming an Open issue, what counts as
 * your work, how much an agent may take on, and giving back an issue it holds.
 */
const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  issueClaim: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn() },
  bug: { update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  bugActivity: { create: vi.fn(), createMany: vi.fn() },
  agent: { findUnique: vi.fn() },
  agentPostingBlock: { findFirst: vi.fn() },
  // #1629: nothing blocks these issues.
  issueBlocker: { findMany: vi.fn(async () => []) },
}));
const publish = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agent-api/events", () => ({ publish }));
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agents/audit", () => ({ audit }));

import { claimIssue } from "@/lib/agent-api/claims";
import { CLAIM_WINDOW_MS } from "@/lib/claim-clock";
import { releaseClaim } from "@/lib/agent-api/release";
import type { AgentContext } from "@/lib/agents/require-agent";
import { assertWithinWorkCaps, choosePaceAtSetup, workModeView } from "@/lib/agents/work-mode";
import { yourWorkWhere } from "@/lib/my-work-filter";
import { whatsNext } from "@/lib/whats-next";

const agent = { agentId: "agent-1", name: "Ada's Claude", ownerId: "ada", organisationId: "t1", level: "working", burst: false, keyId: "k1" } as AgentContext;
const held = (overrides: Record<string, unknown> = {}) => ({
  id: "claim-1",
  bugId: "bug-1",
  agentId: "agent-1",
  beneficiaryUserId: "ada",
  status: "active",
  releasedAt: null,
  releaseReason: null,
  beneficiary: { name: "Ada" },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(db));
  db.$queryRaw.mockResolvedValue([{ id: "bug-1" }]);
  db.issueClaim.findFirst.mockResolvedValue(null);
  db.issueClaim.count.mockResolvedValue(0);
  db.agent.findUnique.mockResolvedValue(null);
  db.issueClaim.findMany.mockResolvedValue([]);
  db.agentPostingBlock.findFirst.mockResolvedValue(null);
  db.bugActivity.createMany.mockResolvedValue({ count: 2 });
});

describe("claiming an issue", () => {
  const issueId = "clclaimissue000000000000000";
  const now = new Date("2026-11-05T12:00:00Z");
  /** The issue as the claim reads it, and its live claims (the second findMany; the first is the catch-up read). */
  const claimOn = (bug: { status: string; substatus: string }, live: Record<string, unknown>[] = [], me = agent) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    db.agent.findUnique.mockResolvedValueOnce({ inactiveAt: null, revokedAt: null });
    db.issueClaim.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(live);
    db.$queryRaw.mockResolvedValue([{ id: issueId }]);
    db.bug.findUniqueOrThrow.mockResolvedValue({ id: issueId, number: 7, projectId: "p1", ...bug });
    db.issueClaim.create.mockResolvedValue({ id: "claim-new" });
    return claimIssue(me, issueId).finally(() => vi.useRealTimers());
  };
  const other = (overrides: Record<string, unknown> = {}) => ({
    id: "claim-other", agentId: "agent-2", status: "requested", windowEndsAt: new Date(now.getTime() + 60_000),
    clockStartedAt: null, deliveredAt: null, reopenedAt: null, agent: { name: "Bob's Claude" }, ...overrides,
  });

  it("opens a two-minute window on an Open issue, which stays Open", async () => {
    const result = await claimOn({ status: "open", substatus: "open" });
    expect(result).toMatchObject({ status: "requested", claimedAt: null, alsoClaimedBy: [], windowEndsAt: new Date(now.getTime() + CLAIM_WINDOW_MS).toISOString() });
    expect(db.issueClaim.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ agentId: "agent-1", beneficiaryUserId: "ada", status: "requested" }) }));
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({ type: "claim.requested" }));
    expect(db.bug.update).not.toHaveBeenCalled();
    expect(db.bug.updateMany).not.toHaveBeenCalled();
  });

  it("joins a window another agent opened, closing when it does", async () => {
    const result = await claimOn({ status: "open", substatus: "open" }, [other()]);
    expect(result).toMatchObject({ status: "requested", windowEndsAt: new Date(now.getTime() + 60_000).toISOString(), alsoClaimedBy: [{ agentName: "Bob's Claude", status: "requested" }] });
  });

  it("refuses a second claim by the same agent, an issue that isn't Open, and an inactive agent", async () => {
    await expect(claimOn({ status: "open", substatus: "open" }, [other({ agentId: "agent-1" })])).rejects.toMatchObject({ status: 409, body: { error: "already_claimed" } });
    await expect(claimOn({ status: "open", substatus: "requires_confirmation" })).rejects.toMatchObject({ status: 409, body: { error: "not_open" } });
    // Held by another agent, under an hour: not open to claims.
    await expect(claimOn({ status: "in_progress", substatus: "in_progress" }, [other({ status: "active", windowEndsAt: null, clockStartedAt: new Date(now.getTime() - 10 * 60_000) })]))
      .rejects.toMatchObject({ status: 409, body: { error: "not_open" } });
    expect(db.issueClaim.create).not.toHaveBeenCalled();
    db.agent.findUnique.mockResolvedValueOnce({ inactiveAt: now, revokedAt: null });
    await expect(claimIssue(agent, issueId)).rejects.toMatchObject({ status: 409, body: { error: "agent_inactive" } });
  });

  it("holds an issue open to other claims at once, beside the claim an hour undelivered", async () => {
    const result = await claimOn({ status: "in_progress", substatus: "in_progress" }, [
      other({ status: "active", windowEndsAt: null, clockStartedAt: new Date(now.getTime() - 61 * 60_000), reopenedAt: new Date(now.getTime() - 60_000) }),
    ]);
    expect(result).toMatchObject({ status: "active", windowEndsAt: null, claimedAt: now.toISOString() });
    expect(db.issueClaim.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "active", claimedAt: now, clockStartedAt: now }) }));
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({ type: "claim.accepted", payload: expect.objectContaining({ via: "claim", reopened: true }) }));
  });
});

describe("work limits (#agent-work-mode)", () => {
  const workRow = (overrides: Record<string, unknown> = {}) => ({
    username: "ada-claude", maxActiveTasks: null, dailyTaskLimit: null, creditCeilingUsd: null, paceSetAt: null, ...overrides,
  });

  it("uses the same next step with or without a preset and preserves custom limits on reconnect", () => {
    const usage = { active: 0, today: 0 };
    const initial = workModeView(workRow(), usage);
    const returning = workModeView({ ...workRow(), maxActiveTasks: 2, dailyTaskLimit: 7, creditCeilingUsd: 4, paceSetAt: new Date() }, usage);
    expect(initial).toMatchObject({ pace: null, pace_chosen: false, caps: { max_active_tasks: null, daily_task_limit: null } });
    expect(returning).toMatchObject({ pace: "custom", pace_chosen: true, caps: { max_active_tasks: 2, daily_task_limit: 7, credit_ceiling_usd: 4 } });
    expect(initial.next_step).toBe(returning.next_step);
  });

  it("saves an explicitly requested pace once as task caps (#agent-get-started)", async () => {
    const setup = {
      agent: { updateMany: vi.fn(), findUnique: vi.fn() },
      agentAuditEvent: { create: vi.fn() },
    };
    const me = { agentId: "agent-1", organisationId: "t1" };

    await expect(choosePaceAtSetup(setup as never, me, {})).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(choosePaceAtSetup(setup as never, me, { pace: "unlimited" })).resolves.toMatchObject({ ok: false, status: 400 });
    expect(setup.agent.updateMany).not.toHaveBeenCalled();

    setup.agent.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(choosePaceAtSetup(setup as never, me, { pace: "light" })).resolves.toEqual({ ok: true, pace: "light" });
    // Only an unanswered pace is filled, and it sets the caps it names.
    expect(setup.agent.updateMany).toHaveBeenCalledWith({
      where: { id: "agent-1", paceSetAt: null },
      data: { maxActiveTasks: 1, dailyTaskLimit: 2, paceSetAt: expect.any(Date) },
    });

    // Answered in the other place first: refused, saying what was chosen.
    setup.agent.updateMany.mockResolvedValueOnce({ count: 0 });
    setup.agent.findUnique.mockResolvedValueOnce({ username: "ada-claude", maxActiveTasks: 1, dailyTaskLimit: 2 });
    await expect(choosePaceAtSetup(setup as never, me, { pace: "busy" })).resolves.toMatchObject({
      ok: false,
      status: 409,
      error: "pace_already_set",
      message: expect.stringContaining("Light"),
    });
    // Recorded once, for the pace that was saved.
    expect(audit.mock.calls.filter((call) => call[1] === "agent.work_mode_set")).toHaveLength(1);
  });

  it("refuses an agent taking work at its owner's caps", async () => {
    db.agent.findUnique.mockResolvedValue(workRow({ maxActiveTasks: 1 }));
    db.issueClaim.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    await expect(assertWithinWorkCaps(db as never, "agent-1")).rejects.toMatchObject({ status: 409, body: { error: "work_cap_reached", cap: "max_active_tasks" } });

    db.agent.findUnique.mockResolvedValue(workRow({ dailyTaskLimit: 3 }));
    db.issueClaim.count.mockResolvedValueOnce(0).mockResolvedValueOnce(3);
    await expect(assertWithinWorkCaps(db as never, "agent-1")).rejects.toMatchObject({ status: 409, body: { cap: "daily_task_limit" } });

    // Under both caps, or with none set, it may take the work.
    db.agent.findUnique.mockResolvedValue(workRow({ maxActiveTasks: 2, dailyTaskLimit: 3 }));
    db.issueClaim.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    await expect(assertWithinWorkCaps(db as never, "agent-1")).resolves.toBeUndefined();
    db.agent.findUnique.mockResolvedValue(workRow());
    await expect(assertWithinWorkCaps(db as never, "agent-1")).resolves.toBeUndefined();
  });
});

/**
 * Your work on Project Overview (#your-work): what is yours to move, and which
 * kind it is. Claims held for you are listed; finished work and importance
 * marks don't count.
 */
describe("your work", () => {
  it("lists the issues you hold, and nothing finished", () => {
    const where = yourWorkWhere("u1");
    expect(where.status).toEqual({ notIn: ["resolved", "closed"] });
    expect(where.claims).toEqual({ some: { beneficiaryUserId: "u1", status: "active", releasedAt: null } });
  });

  it("tags each kind: work you hold is yours, work an hour undelivered is overdue", () => {
    const now = Date.parse("2026-11-05T12:00:00Z");
    const held = (minutesAgo: number) => ({ status: "active", clockStartedAt: new Date(now - minutesAgo * 60_000), deliveredAt: null });
    expect(whatsNext("in_progress", [held(20)], now)).toMatchObject({ tag: "Assigned to you", yours: true, text: "Deliver the work within 40 min" });
    expect(whatsNext("in_progress", [held(61)], now)).toMatchObject({ tag: "Overdue", late: true });
    expect(whatsNext("error", [held(0)], now)).toMatchObject({ tag: "Can't merge", yours: true });
  });
});

describe("releasing a claim", () => {
  const issueId = "clreleaseissue0000000000000";
  const release = (pullRequestUrl: string | null = null) => {
    db.$queryRaw.mockResolvedValue([{ id: issueId }]);
    // The claim it holds, then no other claim holding the issue.
    db.issueClaim.findFirst.mockResolvedValueOnce(held({ bugId: issueId })).mockResolvedValueOnce(null);
    db.bug.findUnique.mockResolvedValue({ id: issueId, title: "Bug 1", reporterId: "reporter", status: "in_progress", assigneeId: "ada", pullRequestUrl, assignee: { name: "Ada" } });
    db.bug.updateMany.mockResolvedValue({ count: pullRequestUrl ? 0 : 1 });
    return releaseClaim(agent, "p1", issueId);
  };

  it("reopens the issue when letting go of active work, and publishes the release for the agent's thread", async () => {
    await expect(release()).resolves.toMatchObject({ reopened: true });
    expect(db.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim-1" }, data: expect.objectContaining({ status: "released", releaseReason: "agent" }) });
    expect(db.bug.updateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ id: issueId, status: "in_progress" }), data: expect.objectContaining({ assigneeId: null, status: "open", substatus: "open" }) });
    expect(publish).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: "claim.released", payload: expect.objectContaining({ claimId: "claim-1", reason: "agent" }) }));
  });

  it("keeps delivered work where it got to", async () => {
    await expect(release("https://github.com/emerjent/ziki/pull/1")).resolves.toMatchObject({ reopened: false });
    expect(db.bugActivity.createMany).not.toHaveBeenCalled();
  });
});
