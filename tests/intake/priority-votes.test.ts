import { beforeEach, describe, expect, it, vi } from "vitest";
import { averagePriority, setPriorityVote } from "@/lib/priority";

/**
 * Priority votes (#1573): one vote per person and per agent, from 1 to 5; a newer vote replaces theirs; the priority
 * is the rounded average (half up) of every vote, each counting the same; no votes means no priority.
 */

type Row = { id: string; bugId: string | null; ideaId: string | null; userId: string; agentId: string | null; voterKey: string; level: number };

function fakeDb() {
  const votes: Row[] = [];
  const bugs = new Map<string, { priority: number | null; priorityVoteCount: number; triagedAt?: Date }>([["bug-1", { priority: null, priorityVoteCount: 0 }]]);
  let next = 0;
  const db = {
    priorityVote: {
      findUnique: async ({ where }: { where: { bugId_voterKey: { bugId: string; voterKey: string } } }) =>
        votes.find((row) => row.bugId === where.bugId_voterKey.bugId && row.voterKey === where.bugId_voterKey.voterKey) ?? null,
      findMany: async ({ where }: { where: { bugId: string } }) => votes.filter((row) => row.bugId === where.bugId),
      create: async ({ data }: { data: Omit<Row, "id" | "ideaId"> & { ideaId?: string } }) => {
        const row = { id: `v${++next}`, ideaId: null, ...data } as Row;
        votes.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: { level: number } }) => Object.assign(votes.find((row) => row.id === where.id)!, data),
      delete: async ({ where }: { where: { id: string } }) => votes.splice(votes.findIndex((row) => row.id === where.id), 1)[0],
    },
    bug: {
      findUnique: async ({ where }: { where: { id: string } }) => bugs.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: { priority: number | null; priorityVoteCount: number } }) => Object.assign(bugs.get(where.id)!, data),
    },
  };
  return { db: db as never, bugs, votes };
}

describe("the priority is the rounded average of every vote", () => {
  it("has no priority without votes, and rounds half up", () => {
    expect(averagePriority([])).toBeNull();
    expect(averagePriority([2, 3])).toBe(3);
    expect(averagePriority([1, 1, 2])).toBe(1);
    expect(averagePriority([5, 4, 4, 1])).toBe(4);
  });
});

describe("setPriorityVote", () => {
  let state: ReturnType<typeof fakeDb>;
  beforeEach(() => {
    state = fakeDb();
  });

  it("counts a person and their agent as separate voters, and a newer vote replaces the old one", async () => {
    await setPriorityVote(state.db, { bugId: "bug-1" }, { userId: "ada", agentId: null }, 5);
    const withAgent = await setPriorityVote(state.db, { bugId: "bug-1" }, { userId: "ada", agentId: "agent-1" }, 2);
    expect(withAgent).toMatchObject({ priority: 4, votes: 2, changed: true });

    const replaced = await setPriorityVote(state.db, { bugId: "bug-1" }, { userId: "ada", agentId: null }, 1);
    expect(replaced).toMatchObject({ priority: 2, votes: 2, yourVote: 1, changed: true });
    expect(state.bugs.get("bug-1")).toEqual({ priority: 2, priorityVoteCount: 2 });
  });

  it("changes nothing for the same vote, and taking a vote back recounts", async () => {
    await setPriorityVote(state.db, { bugId: "bug-1" }, { userId: "ada", agentId: null }, 3);
    expect(await setPriorityVote(state.db, { bugId: "bug-1" }, { userId: "ada", agentId: null }, 3)).toMatchObject({ changed: false, votes: 1 });

    const cleared = await setPriorityVote(state.db, { bugId: "bug-1" }, { userId: "ada", agentId: null }, null);
    expect(cleared).toMatchObject({ priority: null, votes: 0, changed: true });
    expect(state.bugs.get("bug-1")).toEqual({ priority: null, priorityVoteCount: 0 });
  });

  it("leaves the priority triage set alone", async () => {
    state.bugs.set("bug-1", { priority: 5, priorityVoteCount: 0, triagedAt: new Date() });
    expect(await setPriorityVote(state.db, { bugId: "bug-1" }, { userId: "ada", agentId: null }, 1)).toMatchObject({ priority: 5, votes: 0 });
    expect(state.bugs.get("bug-1")).toMatchObject({ priority: 5, priorityVoteCount: 0 });
  });
});

describe("an agent can't vote on the priority of work it holds", () => {
  it("refuses with holds_issue", async () => {
    vi.resetModules();
    vi.doMock("@/lib/prisma", () => ({
      prisma: {
        bug: { findFirst: vi.fn().mockResolvedValue({ id: "bug-1", number: 7 }) },
        issueClaim: { findFirst: vi.fn().mockResolvedValue({ id: "claim-1" }) },
        $transaction: vi.fn(),
      },
    }));
    vi.doMock("@/lib/issue-ref", () => ({ issueIdFor: vi.fn().mockResolvedValue("bug-1"), parseIssueRef: vi.fn() }));
    const { agentPriorityVote } = await import("@/lib/agent-api/priority-votes");
    const agent = { agentId: "agent-1", ownerId: "ada", organisationId: "org-1" } as never;
    await expect(agentPriorityVote(agent, { organisationId: "org-1", projectId: "p-1" }, "7", 5)).rejects.toMatchObject({ status: 409, body: { error: "holds_issue" } });
  });
});
