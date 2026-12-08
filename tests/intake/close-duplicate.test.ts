import { beforeEach, describe, expect, it, vi } from "vitest";

/** Duplicate links (#285) and the owner's answer to a close by votes (#your-decisions). */
const state = vi.hoisted(() => ({
  bug: {} as Record<string, unknown>,
  otherIssues: [] as Array<{ id: string; number: number; project: { slug: string } }>,
}));

const db = vi.hoisted(() => ({
  bug: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  bugActivity: { create: vi.fn() },
  closeSuggestion: {
    findUnique: vi.fn(async () => null),
    upsert: vi.fn(async () => ({})),
    aggregate: vi.fn(),
    count: vi.fn(async () => 2),
    findMany: vi.fn(async () => [{ onBehalfOfUserId: "cara" }, { onBehalfOfUserId: "bob" }]),
  },
  comment: { create: vi.fn(async () => ({ id: "comment1" })) },
  user: { findUnique: vi.fn(async () => ({ name: "Ada" })) },
  issueClaim: { findMany: vi.fn(async () => []), updateMany: vi.fn() },
  // Closing refunds the issue's escrow; these issues were never funded.
  coinEntry: { aggregate: vi.fn(async () => ({ _sum: { amount: 0 } })) },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const publish = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agent-api/events", () => ({ publish }));
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agents/audit", () => ({ audit }));

import { agreeWithClose, respondToClose } from "@/lib/agent-api/close-suggestions";
import { IssueApiError } from "@/lib/agent-api/errors";
import { DUPLICATE_ERRORS, duplicateLinkProblem } from "@/lib/duplicates";

function bugRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "bug1",
    number: 7,
    organisationId: "t1",
    projectId: "p1",
    status: "open", substatus: "open",
    isDeleted: false,
    reporterId: "ada",
    beneficiaryUserId: "ada",
    assigneeId: null,
    duplicateOfId: null,
    createdByAgentId: "agent-ada",
    createdByAgent: { ownerUserId: "ada" },
    claims: [],
    ...overrides,
  };
}

async function rejection(promise: Promise<unknown>): Promise<IssueApiError> {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(IssueApiError);
  return error as IssueApiError;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.bug = bugRow();
  state.otherIssues = [{ id: "bug0", number: 3, project: { slug: "ziki" } }];
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.$queryRaw.mockResolvedValue([]);
  db.bug.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
    if (where.id === state.bug.id || where.number === state.bug.number) return state.bug;
    return state.otherIssues.find((issue) => issue.id === where.id || issue.number === where.number) ?? null;
  });
  db.bug.findUnique.mockImplementation(async () => state.bug);
  db.bug.findMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    where.id === state.bug.id ? [state.bug] : state.otherIssues.filter((issue) => (where.id as { in?: string[] })?.in?.includes(issue.id)),
  );
  db.bug.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    state.bug = { ...state.bug, ...data };
    return state.bug;
  });
  db.bugActivity.create.mockResolvedValue({});
});

describe("duplicate links (#285)", () => {
  const side = (id: string, number: number, extra: Partial<{ isDeleted: boolean; duplicateOfId: string | null }> = {}) => ({ id, number, isDeleted: false, duplicateOfId: null, ...extra });
  const a = side("a", 1);
  const b = side("b", 2);

  it("allows a plain link and refuses a self link or a deleted target", () => {
    expect(duplicateLinkProblem(a, b, 0)).toBeNull();
    expect(duplicateLinkProblem(a, a, 0)).toBe(DUPLICATE_ERRORS.self);
    expect(duplicateLinkProblem(a, side("b", 2, { isDeleted: true }), 0)).toBe(DUPLICATE_ERRORS.targetDeleted);
  });

  it("refuses chains: a target that is a duplicate, or an issue that has duplicates", () => {
    expect(duplicateLinkProblem(a, side("b", 2, { duplicateOfId: "c" }), 0, { number: 3 })).not.toBeNull();
    expect(duplicateLinkProblem(a, b, 2)).not.toBeNull();
  });
});

describe("the owner's answer to a close by votes (#your-decisions)", () => {
  const ada = { organisationId: "t1", userId: "ada" };
  const reply = { evidence: "#3 is about the desktop app; this is the mobile page, with its own screenshot." };

  beforeEach(() => {
    state.bug = bugRow({
      status: "closed", substatus: "closed", title: "Tabs are empty on mobile",
      closeReason: "duplicate", closeEvidence: "Same as #3.", duplicateOfId: "bug0", closedAt: new Date(),
    });
  });

  it("posts the owner's reply, leaving the close as it is", async () => {
    await respondToClose(ada, "p1", "7", reply);
    expect(db.comment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ authorId: "ada", body: reply.evidence }) }));
    expect(state.bug).toMatchObject({ status: "closed", closeReason: "duplicate", duplicateOfId: "bug0" });
    expect(db.bug.update).not.toHaveBeenCalled();
  });

  it("records the owner's agreement, and refuses anyone else, an open issue or a withdrawal", async () => {
    await agreeWithClose(ada, "p1", "7");
    expect(state.bug.closeAgreedAt).toBeInstanceOf(Date);
    expect((await rejection(respondToClose({ organisationId: "t1", userId: "bob" }, "p1", "7", reply))).status).toBe(403);
    state.bug = { ...state.bug, status: "open", substatus: "open", closeReason: null };
    expect((await rejection(agreeWithClose(ada, "p1", "7"))).status).toBe(409);
    state.bug = { ...state.bug, status: "closed", substatus: "closed", closeReason: "withdrawn" };
    expect((await rejection(respondToClose(ada, "p1", "7", reply))).status).toBe(409);
    expect(db.comment.create).not.toHaveBeenCalled();
  });

  it("refuses a reply when nobody but the owner voted for the reason it closed with", async () => {
    db.closeSuggestion.count.mockResolvedValueOnce(0);
    expect((await rejection(respondToClose(ada, "p1", "7", reply))).status).toBe(409);
    expect(db.closeSuggestion.count).toHaveBeenCalledWith({ where: { bugId: "bug1", reason: "duplicate", onBehalfOfUserId: { not: "ada" } } });
    expect(db.comment.create).not.toHaveBeenCalled();
  });
});
