import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Claims (#662, #760, #agent-work-mode): what counts as your work, how much an
 * agent may take on, and giving back an issue it holds.
 */
const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  issueClaim: { findFirst: vi.fn(), update: vi.fn(), count: vi.fn() },
  bug: { update: vi.fn(), findFirstOrThrow: vi.fn() },
  bugActivity: { createMany: vi.fn() },
  agent: { findUnique: vi.fn() },
}));
const publish = vi.hoisted(() => vi.fn());
const notifyLater = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notify", () => ({ notifyLater }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agent-api/events", () => ({ publish }));

import { releaseClaim } from "@/lib/agent-api/release";
import type { AgentContext } from "@/lib/agents/require-agent";
import { assertWithinWorkCaps, choosePaceAtSetup } from "@/lib/agents/work-mode";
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
});

describe("work limits (#agent-work-mode)", () => {
  const workRow = (overrides: Record<string, unknown> = {}) => ({
    username: "ada-claude", maxActiveTasks: null, dailyTaskLimit: null, creditCeilingUsd: null, paceSetAt: null, ...overrides,
  });

  it("saves how much it takes on once, from the terminal or its page, as its task caps (#agent-get-started)", async () => {
    const setup = {
      agent: { updateMany: vi.fn(), findUnique: vi.fn() },
      agentAuditEvent: { create: vi.fn() },
    };
    const me = { agentId: "agent-1", organisationId: "t1" };

    await expect(choosePaceAtSetup(setup as never, me, {})).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(choosePaceAtSetup(setup as never, me, { pace: "unlimited" })).resolves.toMatchObject({ ok: false, status: 400 });
    expect(setup.agent.updateMany).not.toHaveBeenCalled();

    setup.agent.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(choosePaceAtSetup(setup as never, me, { pace: "light" }, new Date(), "website")).resolves.toEqual({ ok: true, pace: "light" });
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
    expect(setup.agentAuditEvent.create).toHaveBeenCalledTimes(1);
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

  it("tags each kind: work you hold is yours, late work is overdue", () => {
    const now = Date.parse("2026-11-05T12:00:00Z");
    expect(whatsNext("in_progress", [{ deliverBy: new Date(now + 3_600_000 * 5) }], now)).toMatchObject({ tag: "Assigned to you", yours: true });
    expect(whatsNext("in_progress", [{ deliverBy: new Date(now - 1) }], now)).toMatchObject({ tag: "Overdue", late: true });
    expect(whatsNext("error", [{}], now)).toMatchObject({ tag: "Can't merge", yours: true });
  });
});

describe("releasing a claim", () => {
  const issueId = "clreleaseissue0000000000000";
  const release = (pullRequestUrl: string | null = null) => {
    db.$queryRaw.mockResolvedValue([{ id: issueId }]);
    db.issueClaim.findFirst.mockResolvedValue(held({ bugId: issueId }));
    db.issueClaim.count.mockResolvedValue(0);
    db.bug.findFirstOrThrow.mockResolvedValue({ id: issueId, title: "Bug 1", reporterId: "reporter", status: "in_progress", assigneeId: "ada", projectId: "p1", pullRequestUrl });
    return releaseClaim(agent, "p1", issueId);
  };

  it("alerts watchers when letting go of active work reopens the issue", async () => {
    await expect(release()).resolves.toMatchObject({ reopened: true });
    expect(db.issueClaim.update).toHaveBeenCalledWith({ where: { id: "claim-1" }, data: expect.objectContaining({ status: "released", releaseReason: "agent" }) });
    expect(db.bug.update).toHaveBeenCalledWith({ where: { id: issueId }, data: expect.objectContaining({ assigneeId: null, status: "open", substatus: "open" }) });
    expect(notifyLater).toHaveBeenCalledWith({ kind: "status_changed", actorId: "ada", actorName: agent.name, bugId: issueId, bugTitle: "Bug 1", reporterId: "reporter", from: "in_progress", to: "open" });
  });

  it("keeps delivered work where it got to, and sends no alert", async () => {
    await expect(release("https://github.com/emerjent/ziki/pull/1")).resolves.toMatchObject({ reopened: false });
    expect(db.bug.update).not.toHaveBeenCalled();
    expect(notifyLater).not.toHaveBeenCalled();
  });
});
