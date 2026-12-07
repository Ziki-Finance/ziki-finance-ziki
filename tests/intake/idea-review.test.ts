import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JevAnswer } from "@/lib/jev";
import { resetWorkflowCache } from "@/lib/workflow";

/**
 * #jev-review: what happens to a new idea after Jev judges it (lib/idea-review.ts), and how people review the ideas it
 * holds. Jev itself is a stand-in here (`deps.ask`); the database is an in-memory idea behind a mocked Prisma client.
 */

type IdeaRow = {
  id: string;
  number: number;
  organisationId: string;
  projectId: string;
  status: string;
  track: string;
  source: string;
  reporterId: string;
  beneficiaryUserId: string;
  createdByAgentId: string | null;
  createdByOwnerId: string | null;
  reviewState: string | null;
  reviewApprovalsNeeded: number | null;
  jevResult: unknown;
  humanApprovalKind: string | null;
  issueId: string | null;
  typeId: string | null;
  securityFinding: { ideaId: string } | null;
  type: { name: string; security: boolean } | null;
};

const state = vi.hoisted(() => ({
  idea: null as unknown as IdeaRow,
  org: { reviewApprovalsNeeded: 1, escalatedReviewApprovalsNeeded: 2 },
  reviews: [] as { reviewerId: string; decision: "approve" | "reject"; note: string | null }[],
  memberships: new Map<string, { role: string; hiddenTypeIds: string[] }>(),
}));

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  idea: { findUnique: vi.fn(), findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
  organisation: { findUnique: vi.fn() },
  projectWorkflow: { findUnique: vi.fn() },
  ideaReview: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn() },
  membership: { findUnique: vi.fn() },
  projectMembership: { findUnique: vi.fn() },
  bug: { create: vi.fn(), update: vi.fn() },
  priorityVote: { updateMany: vi.fn(async () => ({ count: 0 })), findMany: vi.fn(async () => []) },
  attachment: { updateMany: vi.fn() },
  comment: { updateMany: vi.fn() },
  commentVote: { updateMany: vi.fn() },
  securityFinding: { updateMany: vi.fn() },
}));
const publish = vi.hoisted(() => vi.fn());
const budget = vi.hoisted(() => ({
  reserveLlmBudget: vi.fn(),
  settleLlmUsage: vi.fn(),
  releaseLlmReservation: vi.fn(),
  linkLlmUsageToIdea: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agent-api/events", () => ({ publish }));
vi.mock("@/lib/agents/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/llm-budget", () => budget);
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { recordIdeaReview, reviewNewIdea } from "@/lib/idea-review";

const actor = { organisationId: "t1", userId: "ada" };
const usage = { inputTokens: 528, outputTokens: 47, reportedCostUsd: 0.000022176 };
const answer = (choice: "auto_approve" | "human_review" | "escalated_review", confidence = 0.95): JevAnswer => ({
  ok: true, model: "typesafe/jev-1.14-20261014", choice, probabilities: { [choice]: confidence }, confidence, usage,
});
const askWith = (result: JevAnswer) => vi.fn(async () => result);

function freshIdea(overrides: Partial<IdeaRow> = {}): IdeaRow {
  return {
    id: "i1", number: 7, organisationId: "t1", projectId: "p1", status: "open", track: "product", source: "internal",
    reporterId: "ada", beneficiaryUserId: "ada", createdByAgentId: null, createdByOwnerId: null,
    reviewState: null, reviewApprovalsNeeded: null, jevResult: null, humanApprovalKind: null, issueId: null, typeId: null,
    securityFinding: null, type: { name: "Feature", security: false },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetWorkflowCache();
  db.projectWorkflow.findUnique.mockResolvedValue(null);
  vi.stubEnv("OPEN_ROUTER_KEY", "test-key");
  state.idea = freshIdea();
  state.org = { reviewApprovalsNeeded: 1, escalatedReviewApprovalsNeeded: 2 };
  state.reviews = [];
  state.memberships = new Map([
    ["bob", { role: "member", hiddenTypeIds: [] }],
    ["cara", { role: "member", hiddenTypeIds: [] }],
    ["dan", { role: "member", hiddenTypeIds: ["t-secret"] }],
  ]);

  db.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(db));
  db.$queryRaw.mockImplementation(async () => [{ ...state.idea }]);
  // The idea as reviewNewIdea loads it (with what Jev reads), and as the review transactions read it.
  const fullIdea = async () => ({
    ...state.idea,
    organisation: { name: "Demo" },
    project: { name: "Ziki web" },
    title: "Sort ideas by last update",
    summary: "Sorting by last update shows what moved.",
    description: "Add a Last update sort to the Ideas list.",
  });
  db.idea.findUnique.mockImplementation(fullIdea);
  db.idea.findFirst.mockImplementation(fullIdea);
  db.idea.findUniqueOrThrow.mockResolvedValue({
    title: "Sort ideas by last update", summary: "s", description: "d", typeId: null, assetId: null, proofLinks: [],
    reporterId: "ada", beneficiaryUserId: "ada", createdByAgentId: null,
  });
  db.idea.update.mockImplementation(async ({ data }: { data: Partial<IdeaRow> }) => {
    Object.assign(state.idea, data);
    return state.idea;
  });
  db.organisation.findUnique.mockImplementation(async () => state.org);
  db.ideaReview.findUnique.mockImplementation(async ({ where }: { where: { ideaId_reviewerId: { reviewerId: string } } }) =>
    state.reviews.find((row) => row.reviewerId === where.ideaId_reviewerId.reviewerId) ?? null);
  db.ideaReview.create.mockImplementation(async ({ data }: { data: { reviewerId: string; decision: "approve" | "reject"; note: string | null } }) => {
    state.reviews.push({ reviewerId: data.reviewerId, decision: data.decision, note: data.note });
    return data;
  });
  db.ideaReview.findMany.mockImplementation(async () => state.reviews.filter((row) => row.decision === "approve").map((row) => ({ reviewerId: row.reviewerId })));
  db.membership.findUnique.mockImplementation(async ({ where }: { where: { organisationId_userId: { userId: string } } }) =>
    state.memberships.get(where.organisationId_userId.userId) ?? null);
  db.projectMembership.findUnique.mockResolvedValue(null);
  db.bug.create.mockResolvedValue({ id: "b9", number: 42 });

  budget.reserveLlmBudget.mockResolvedValue({ ok: true, reservation: { id: "u1", organisationId: "t1", model: "typesafe/jev-1.14", reservedMicroUsd: 200 } });
  budget.settleLlmUsage.mockResolvedValue(25);
});

describe("reviewNewIdea", () => {
  it("makes a confidently approved idea an issue at once", async () => {
    const result = await reviewNewIdea("i1", actor, { ask: askWith(answer("auto_approve", 0.96)) });

    expect(result).toMatchObject({ state: "live", approvalsNeeded: null, issue: { id: "b9", number: 42 } });
    expect(db.bug.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ substatus: "requires_confirmation" }) }));
    expect(state.idea).toMatchObject({ status: "converted", reviewState: "live", issueId: "b9", convertedByAgentId: null });
    expect(state.idea.jevResult).toMatchObject({ outcome: "auto_approve", choice: "auto_approve", confidence: 0.96, called: true, costMicroUsd: 25, reportedCostUsd: 0.000022176 });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.converted",
      payload: expect.objectContaining({ via: "jev_auto_approve", confidence: 0.96, issueNumber: 42 }),
    }));
  });

  it("starts the issue Open when the project needs no confirmations, and at Requires confirmation when it needs some (#workflow-gates)", async () => {
    const workflowRow = (confirmationsNeeded: number | null, defaultConfirmationsNeeded: number | null) => ({
      confirmationsNeeded, humanApprovalsNeeded: null, project: { organisation: { humanApprovalsNeeded: 1, defaultConfirmationsNeeded } },
    });
    // A new project's row follows its organisation, which sets none: nothing to confirm.
    resetWorkflowCache();
    db.projectWorkflow.findUnique.mockResolvedValue(workflowRow(null, null));
    await reviewNewIdea("i1", actor, { ask: askWith(answer("auto_approve", 0.96)) });
    expect(db.bug.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "open", substatus: "open" }) }));

    // The organisation asks for confirmations, and the project follows it.
    resetWorkflowCache();
    state.idea.status = "open"; state.idea.reviewState = null; state.idea.issueId = null;
    db.projectWorkflow.findUnique.mockResolvedValue(workflowRow(null, 2));
    await reviewNewIdea("i1", actor, { ask: askWith(answer("auto_approve", 0.96)) });
    expect(db.bug.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ substatus: "requires_confirmation" }) }));

    // The project turns it off itself, whatever the organisation asks.
    resetWorkflowCache();
    state.idea.status = "open"; state.idea.reviewState = null; state.idea.issueId = null;
    db.projectWorkflow.findUnique.mockResolvedValue(workflowRow(0, 2));
    await reviewNewIdea("i1", actor, { ask: askWith(answer("auto_approve", 0.96)) });
    expect(db.bug.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ substatus: "open" }) }));
  });

  it("holds an idea for review with the organisation's count", async () => {
    const result = await reviewNewIdea("i1", actor, { ask: askWith(answer("human_review")) });
    expect(result).toMatchObject({ state: "needs_review", approvalsNeeded: 1, issue: null });
    expect(state.idea).toMatchObject({ status: "open", reviewState: "needs_review", reviewApprovalsNeeded: 1 });
    expect(db.bug.create).not.toHaveBeenCalled();
  });

  it("holds an idea for escalated review with the organisation's escalated count", async () => {
    const result = await reviewNewIdea("i1", actor, { ask: askWith(answer("escalated_review", 1)) });
    expect(result).toMatchObject({ state: "needs_escalated_review", approvalsNeeded: 2 });
    expect(state.idea).toMatchObject({ reviewState: "needs_escalated_review", reviewApprovalsNeeded: 2 });
  });

  it("takes the counts from the organisation's settings when the idea is held", async () => {
    state.org = { reviewApprovalsNeeded: 3, escalatedReviewApprovalsNeeded: 5 };
    await reviewNewIdea("i1", actor, { ask: askWith(answer("escalated_review", 1)) });
    expect(state.idea.reviewApprovalsNeeded).toBe(5);
  });

  it("holds a low-confidence approval for review", async () => {
    const result = await reviewNewIdea("i1", actor, { ask: askWith(answer("auto_approve", 0.55)) });
    expect(result).toMatchObject({ state: "needs_review", approvalsNeeded: 1 });
    expect(state.idea.jevResult).toMatchObject({ choice: "auto_approve", outcome: "human_review", reason: "low_confidence" });
  });

  it("holds an idea for review when Jev fails, and gives back the reservation when it used nothing", async () => {
    const ask = askWith({ ok: false, model: "typesafe/jev-1.14", reason: "timeout", usage: null });
    const result = await reviewNewIdea("i1", actor, { ask });
    expect(result).toMatchObject({ state: "needs_review" });
    expect(state.idea.jevResult).toMatchObject({ reason: "timeout", called: true, costMicroUsd: 0 });
    expect(budget.releaseLlmReservation).toHaveBeenCalledWith("u1");
    expect(budget.settleLlmUsage).not.toHaveBeenCalled();
  });

  it("holds an idea for review when the organisation's LLM allowance is used up, without calling Jev", async () => {
    budget.reserveLlmBudget.mockResolvedValue({ ok: false, reason: "exhausted" });
    const ask = askWith(answer("auto_approve", 0.99));
    const result = await reviewNewIdea("i1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(result).toMatchObject({ state: "needs_review" });
    expect(state.idea.jevResult).toMatchObject({ reason: "budget_exhausted", called: false });
  });

  it("sends a security finding to escalated review without calling Jev or spending the allowance", async () => {
    state.idea = freshIdea({ securityFinding: { ideaId: "i1" } });
    const ask = askWith(answer("auto_approve", 0.99));
    const result = await reviewNewIdea("i1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(budget.reserveLlmBudget).not.toHaveBeenCalled();
    expect(result).toMatchObject({ state: "needs_escalated_review", approvalsNeeded: 2 });
  });

  it("never approves an idea its filer flagged as needing human approval", async () => {
    state.idea = freshIdea({ humanApprovalKind: "new_feature" });
    const result = await reviewNewIdea("i1", actor, { ask: askWith(answer("auto_approve", 0.99)) });
    expect(result).toMatchObject({ state: "needs_review" });
    expect(state.idea.jevResult).toMatchObject({ reason: "flagged_by_filer" });
  });

  it("charges the call to the filer and links it to the idea", async () => {
    await reviewNewIdea("i1", actor, { ask: askWith(answer("human_review")) });
    expect(budget.reserveLlmBudget).toHaveBeenCalledWith(expect.objectContaining({ actor, purpose: "idea_review", model: "typesafe/jev-1.14" }));
    expect(budget.settleLlmUsage).toHaveBeenCalledWith("u1", usage, expect.any(Date), 0.000022176);
    expect(budget.linkLlmUsageToIdea).toHaveBeenCalledWith(db, "u1", "i1");
  });

  it("leaves an idea already judged as it is", async () => {
    state.idea = freshIdea({ reviewState: "needs_review", reviewApprovalsNeeded: 1 });
    const ask = askWith(answer("auto_approve", 0.99));
    await reviewNewIdea("i1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(db.idea.update).not.toHaveBeenCalled();
  });
});

describe("recordIdeaReview", () => {
  const held = (reviewState: "needs_review" | "needs_escalated_review", needed: number) => {
    state.idea = freshIdea({ reviewState, reviewApprovalsNeeded: needed });
  };

  it("makes an idea held for review an issue on the one approval it needs", async () => {
    held("needs_review", 1);
    const result = await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" });
    expect(result).toMatchObject({ state: "live", approvals: 1, needed: 1, issue: { id: "b9", number: 42 } });
    expect(state.idea).toMatchObject({ status: "converted", reviewState: "live" });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.converted",
      payload: expect.objectContaining({ via: "review", approvedByUserIds: ["bob"], needed: 1 }),
    }));
  });

  it("needs two different people for escalated review", async () => {
    held("needs_escalated_review", 2);
    const first = await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" });
    expect(first).toMatchObject({ state: "needs_escalated_review", approvals: 1, needed: 2, issue: null });
    expect(db.bug.create).not.toHaveBeenCalled();
    const second = await recordIdeaReview({ user: { id: "cara" }, ideaId: "i1", decision: "approve" });
    expect(second).toMatchObject({ state: "live", approvals: 2, issue: { number: 42 } });
  });

  it("counts one person once: approving again changes nothing", async () => {
    held("needs_escalated_review", 2);
    await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" });
    const again = await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" });
    expect(again).toMatchObject({ state: "needs_escalated_review", approvals: 1, alreadyReviewed: true, issue: null });
    expect(db.ideaReview.create).toHaveBeenCalledTimes(1);
    expect(db.bug.create).not.toHaveBeenCalled();
  });

  it("refuses a different decision from someone who already reviewed it", async () => {
    held("needs_escalated_review", 2);
    await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" });
    await expect(recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "reject" })).rejects.toMatchObject({
      status: 409, body: { error: "already_reviewed" },
    });
  });

  it("lets the filer approve their own idea (#1643)", async () => {
    held("needs_review", 1);
    state.memberships.set("ada", { role: "member", hiddenTypeIds: [] });
    const result = await recordIdeaReview({ user: { id: "ada" }, ideaId: "i1", decision: "approve" });
    expect(result).toMatchObject({ state: "live", approvals: 1, needed: 1 });
    expect(db.ideaReview.create).toHaveBeenCalledTimes(1);
  });

  it("lets the owner of the agent that filed it approve it too (#1643)", async () => {
    state.idea = freshIdea({ reporterId: "agent-user", beneficiaryUserId: "agent-user", createdByAgentId: "a1", createdByOwnerId: "bob", reviewState: "needs_review", reviewApprovalsNeeded: 1 });
    const result = await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" });
    expect(result).toMatchObject({ state: "live", approvals: 1 });
  });

  it("rejects the idea on one rejection, keeping the note", async () => {
    held("needs_escalated_review", 2);
    const result = await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "reject", note: "Off topic for this project." });
    expect(result).toMatchObject({ state: "rejected", issue: null });
    expect(state.idea).toMatchObject({ status: "rejected", reviewState: "rejected", rejectReason: "Off topic for this project." });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({ type: "idea.rejected", payload: expect.objectContaining({ via: "review", rejectedByUserId: "bob" }) }));
  });

  it("refuses an idea that isn't held for review", async () => {
    state.idea = freshIdea({ reviewState: "live" });
    await expect(recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" })).rejects.toMatchObject({ status: 409, body: { error: "not_in_review" } });
  });

  it("refuses a member who may not see the idea's category, and someone outside the project", async () => {
    state.idea = freshIdea({ reviewState: "needs_review", reviewApprovalsNeeded: 1, typeId: "t-secret" });
    await expect(recordIdeaReview({ user: { id: "dan" }, ideaId: "i1", decision: "approve" })).rejects.toMatchObject({ status: 403, body: { error: "category_not_allowed" } });
    await expect(recordIdeaReview({ user: { id: "eve" }, ideaId: "i1", decision: "approve" })).rejects.toMatchObject({ status: 403, body: { error: "not_a_member" } });
  });

  it("uses the count the idea was held with, not today's setting", async () => {
    held("needs_review", 1);
    state.org = { reviewApprovalsNeeded: 3, escalatedReviewApprovalsNeeded: 4 };
    const result = await recordIdeaReview({ user: { id: "bob" }, ideaId: "i1", decision: "approve" });
    expect(result).toMatchObject({ state: "live", needed: 1 });
  });
});
