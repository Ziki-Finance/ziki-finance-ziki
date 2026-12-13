import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JevAnswer } from "@/lib/jev";

/**
 * #jev-review, #one-ticket: what happens to a new ticket in Feedback after Jev judges it (lib/ticket-review.ts), and how
 * people review the tickets it holds. Jev itself is a stand-in here (`deps.ask`); the database is an in-memory ticket
 * behind a mocked Prisma client. A ticket keeps its id and number throughout: approving it moves it to Open, a
 * rejection closes it as rejected.
 */

type TicketRow = {
  id: string;
  number: number;
  organisationId: string;
  projectId: string;
  status: string;
  substatus: string;
  track: string;
  source: string;
  reporterId: string;
  beneficiaryUserId: string;
  createdByAgentId: string | null;
  createdByOwnerId: string | null;
  reviewApprovalsNeeded: number | null;
  jevResult: unknown;
  jevEvaluatedAt: Date | null;
  typeId: string | null;
  closeReason?: string | null;
  closeEvidence?: string | null;
  securityFinding: { id: string } | null;
  type: { name: string; security: boolean } | null;
};

const state = vi.hoisted(() => ({
  ticket: null as unknown as TicketRow,
  org: { reviewApprovalsNeeded: 1, escalatedReviewApprovalsNeeded: 2 },
  designNotes: [] as { designRequestVersion: number; body: string; authorId: string }[],
  reviews: [] as { reviewerId: string; decision: "approve" | "reject"; note: string | null }[],
  memberships: new Map<string, { role: string; hiddenTypeIds: string[] }>(),
}));

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  bug: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  bugActivity: { create: vi.fn() },
  organisation: { findUnique: vi.fn() },
  issueReview: { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  ticketPlanVersion: { findFirst: vi.fn(), update: vi.fn() },
  ticketPlanApproval: { deleteMany: vi.fn(), upsert: vi.fn() },
  ticketPlanSuggestion: { create: vi.fn() },
  membership: { findUnique: vi.fn() },
  projectMembership: { findUnique: vi.fn() },
  // #1721: approval reads the claims taken while it waited (none here, so it opens).
  issueClaim: { findMany: vi.fn(async () => []), updateMany: vi.fn() },
}));
const publish = vi.hoisted(() => vi.fn());
const budget = vi.hoisted(() => ({
  reserveLlmBudget: vi.fn(),
  settleLlmUsage: vi.fn(),
  releaseLlmReservation: vi.fn(),
  linkLlmUsageToTicket: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agent-api/events", () => ({ publish }));
vi.mock("@/lib/agents/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/llm-budget", () => budget);
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { ownerApproveTicket, recordTicketReview, reviewNewTicket } from "@/lib/ticket-review";
import type { ReviewCategory } from "@/lib/review-category";

const actor = { organisationId: "t1", userId: "ada" };
const usage = { inputTokens: 528, outputTokens: 47, reportedCostUsd: 0.000022176 };
const answer = (choice: "auto_approve" | "human_review" | "escalated_review", confidence = 0.95, category: ReviewCategory | null = null): JevAnswer => ({
  ok: true, model: "typesafe/jev-1.14-20261014", choice, probabilities: { [choice]: confidence }, confidence, category, usage,
});
const askWith = (result: JevAnswer) => vi.fn(async () => result);

function freshTicket(overrides: Partial<TicketRow> = {}): TicketRow {
  return {
    id: "b1", number: 7, organisationId: "t1", projectId: "p1", status: "feedback", substatus: "needs_review", track: "product", source: "internal",
    reporterId: "ada", beneficiaryUserId: "ada", createdByAgentId: null, createdByOwnerId: null,
    reviewApprovalsNeeded: null, jevResult: null, jevEvaluatedAt: null, typeId: null,
    securityFinding: null, type: { name: "Feature", security: false },
    ...overrides,
  };
}

/** A ticket Jev already held for people, with the number of approvals it needs. */
const held = (substatus: "needs_review" | "needs_escalated_review", needed: number, overrides: Partial<TicketRow> = {}) => {
  state.ticket = freshTicket({ substatus, reviewApprovalsNeeded: needed, jevEvaluatedAt: new Date(), ...overrides });
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("OPEN_ROUTER_KEY", "test-key");
  state.ticket = freshTicket();
  state.org = { reviewApprovalsNeeded: 1, escalatedReviewApprovalsNeeded: 2 };
  state.reviews = [];
  state.designNotes = [];
  db.ticketPlanSuggestion.create.mockImplementation(async ({ data }) => state.designNotes.push(data));
  state.memberships = new Map([
    ["bob", { role: "member", hiddenTypeIds: [] }],
    ["cara", { role: "member", hiddenTypeIds: [] }],
    ["dan", { role: "member", hiddenTypeIds: ["t-secret"] }],
  ]);

  db.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(db));
  // The row lock (lockedTicket) reads the ticket as it is now.
  db.$queryRaw.mockImplementation(async () => [{ ...state.ticket, designChange: (state.ticket.jevResult as { category?: string } | null)?.category === "design_change" }]);
  // The ticket as reviewNewTicket loads it (with what Jev reads), and as the review transactions read it.
  const full = async () => ({
    ...state.ticket,
    organisation: { name: "Demo" },
    project: { name: "Ziki web" },
    title: "Sort tickets by last update",
    summary: "Sorting by last update shows what moved.",
    description: "Add a Last update sort to the Feedback list.",
  });
  db.bug.findFirst.mockImplementation(full);
  db.bug.findUnique.mockImplementation(full);
  db.bug.update.mockImplementation(async ({ data }: { data: Partial<TicketRow> }) => {
    Object.assign(state.ticket, data);
    return state.ticket;
  });
  db.bugActivity.create.mockResolvedValue({});
  db.organisation.findUnique.mockImplementation(async () => state.org);
  db.issueReview.findUnique.mockImplementation(async ({ where }: { where: { bugId_reviewerId: { reviewerId: string } } }) =>
    state.reviews.find((row) => row.reviewerId === where.bugId_reviewerId.reviewerId) ?? null);
  db.issueReview.create.mockImplementation(async ({ data }: { data: { reviewerId: string; decision: "approve" | "reject"; note: string | null } }) => {
    state.reviews.push({ reviewerId: data.reviewerId, decision: data.decision, note: data.note });
    return data;
  });
  db.issueReview.findMany.mockImplementation(async () => state.reviews.filter((row) => row.decision === "approve").map((row) => ({ reviewerId: row.reviewerId })));
  db.membership.findUnique.mockImplementation(async ({ where }: { where: { organisationId_userId: { userId: string } } }) =>
    state.memberships.get(where.organisationId_userId.userId) ?? null);
  db.projectMembership.findUnique.mockResolvedValue(null);

  budget.reserveLlmBudget.mockResolvedValue({ ok: true, reservation: { id: "u1", organisationId: "t1", model: "typesafe/jev-1.14", reservedMicroUsd: 200 } });
  budget.settleLlmUsage.mockResolvedValue(25);
});

describe("reviewNewTicket", () => {
  it("opens a confidently approved ticket at once, keeping its id and number", async () => {
    const result = await reviewNewTicket("b1", actor, { ask: askWith(answer("auto_approve", 0.96)) });

    expect(result).toMatchObject({ substatus: "open", approved: true });
    // No confirmation step: Open, claimable at once.
    expect(state.ticket).toMatchObject({ id: "b1", number: 7, status: "open", substatus: "open" });
    expect(state.ticket.jevResult).toMatchObject({ outcome: "auto_approve", choice: "auto_approve", confidence: 0.96, called: true, costMicroUsd: 25, reportedCostUsd: 0.000022176 });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.approved",
      payload: expect.objectContaining({ via: "jev_auto_approve", confidence: 0.96, issueNumber: 7 }),
    }));
  });

  it("holds a ticket for review with the organisation's count", async () => {
    const result = await reviewNewTicket("b1", actor, { ask: askWith(answer("human_review")) });
    expect(result).toMatchObject({ substatus: "needs_review", approvalsNeeded: 1, approved: false });
    expect(state.ticket).toMatchObject({ status: "feedback", substatus: "needs_review", reviewApprovalsNeeded: 1 });
    expect(publish).not.toHaveBeenCalled();
  });

  it("holds a ticket for escalated review with the organisation's escalated count", async () => {
    const result = await reviewNewTicket("b1", actor, { ask: askWith(answer("escalated_review", 1)) });
    expect(result).toMatchObject({ substatus: "needs_escalated_review", approvalsNeeded: 2 });
    expect(state.ticket).toMatchObject({ status: "feedback", substatus: "needs_escalated_review", reviewApprovalsNeeded: 2 });
  });

  it("takes the counts from the organisation's settings when the ticket is held", async () => {
    state.org = { reviewApprovalsNeeded: 3, escalatedReviewApprovalsNeeded: 5 };
    await reviewNewTicket("b1", actor, { ask: askWith(answer("escalated_review", 1)) });
    expect(state.ticket.reviewApprovalsNeeded).toBe(5);
  });

  it("holds a low-confidence approval for review", async () => {
    const result = await reviewNewTicket("b1", actor, { ask: askWith(answer("auto_approve", 0.55)) });
    expect(result).toMatchObject({ substatus: "needs_review", approvalsNeeded: 1 });
    expect(state.ticket.jevResult).toMatchObject({ choice: "auto_approve", outcome: "human_review", reason: "low_confidence" });
  });

  it("holds a ticket for review when Jev fails, and gives back the reservation when it used nothing", async () => {
    const ask = askWith({ ok: false, model: "typesafe/jev-1.14", reason: "timeout", usage: null });
    const result = await reviewNewTicket("b1", actor, { ask });
    expect(result).toMatchObject({ substatus: "needs_review" });
    expect(state.ticket.jevResult).toMatchObject({ reason: "timeout", called: true, costMicroUsd: 0 });
    expect(budget.releaseLlmReservation).toHaveBeenCalledWith("u1");
    expect(budget.settleLlmUsage).not.toHaveBeenCalled();
  });

  it("holds a ticket for review when the organisation's LLM allowance is used up, without calling Jev", async () => {
    budget.reserveLlmBudget.mockResolvedValue({ ok: false, reason: "exhausted" });
    const ask = askWith(answer("auto_approve", 0.99));
    const result = await reviewNewTicket("b1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(result).toMatchObject({ substatus: "needs_review" });
    expect(state.ticket.jevResult).toMatchObject({ reason: "budget_exhausted", called: false });
  });

  it("sends a security finding to escalated review without calling Jev or spending the allowance", async () => {
    state.ticket = freshTicket({ securityFinding: { id: "f1" } });
    const ask = askWith(answer("auto_approve", 0.99));
    const result = await reviewNewTicket("b1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(budget.reserveLlmBudget).not.toHaveBeenCalled();
    expect(result).toMatchObject({ substatus: "needs_escalated_review", approvalsNeeded: 2 });
  });

  it("records why Jev held it for a person (#1708), and no reason on a ticket it approved", async () => {
    const held = await reviewNewTicket("b1", actor, { ask: askWith(answer("human_review", 0.9, "design_change")) });
    expect(held).toMatchObject({ substatus: "needs_review", jev: { category: "design_change" } });
    expect(state.ticket.jevResult).toMatchObject({ outcome: "human_review", category: "design_change" });

    state.ticket = freshTicket();
    const approved = await reviewNewTicket("b1", actor, { ask: askWith(answer("auto_approve", 0.99, "design_change")) });
    expect(approved).toMatchObject({ substatus: "open", jev: { category: null } });
  });

  it("keeps a design change in Feedback when someone uses quick approval or the owner shortcut", async () => {
    await reviewNewTicket("b1", actor, { ask: askWith(answer("human_review", 0.9, "design_change")) });
    await expect(recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" })).rejects.toMatchObject({ status: 409 });
    await expect(ownerApproveTicket({ organisationId: "t1", projectId: "p1" }, "ada", "b1")).rejects.toMatchObject({ status: 409 });
    expect(state.reviews).toHaveLength(0);
    expect(state.ticket.status).toBe("feedback");
  });

  it("accepts a single revised screenshot, but never a stale image", async () => {
    await reviewNewTicket("b1", actor, { ask: askWith(answer("human_review", 0.9, "design_change")) });
    db.ticketPlanVersion.findFirst.mockResolvedValue({
      id: "v2", planId: "plan", number: 2, resubmitted: true, designs: [{ attachmentId: "new", attachment: { filename: "Connect.png" } }],
    });
    const vote = (option: string) => recordTicketReview({
      user: { id: "bob" }, bugId: "b1", decision: "approve", design: { versionId: "v2", option },
    });
    await expect(vote("old")).rejects.toMatchObject({ status: 409 });
    expect(state.ticket.status).toBe("feedback");
    expect(await vote("new")).toMatchObject({ approved: true, approvals: 1 });
    expect(state.ticket.status).toBe("open");
  });

  it("keeps a design revision request on the reviewed version and rejects stale feedback", async () => {
    await reviewNewTicket("b1", actor, { ask: askWith(answer("human_review", 0.9, "design_change")) });
    db.ticketPlanVersion.findFirst.mockResolvedValue({
      id: "v2", planId: "plan", number: 2, designs: [{ attachmentId: "list" }, { attachmentId: "cards" }],
    });
    const request = { user: { id: "bob" }, bugId: "b1", decision: "reject" as const, note: "Show my last device." };
    await expect(recordTicketReview({ ...request, design: { versionId: "v1" } })).rejects.toMatchObject({ status: 409 });
    expect(state.designNotes).toHaveLength(0);
    const result = await recordTicketReview({ ...request, design: { versionId: "v2" } });
    expect(result).toMatchObject({ approved: false, approvals: 0 });
    expect(state.ticket.status).toBe("feedback");
    expect(state.designNotes).toMatchObject([{ designRequestVersion: 2, body: request.note, authorId: "bob" }]);
  });

  it("holds a security finding for escalated review as Security, without asking Jev", async () => {
    state.ticket = freshTicket({ type: { name: "Security", security: true } });
    const ask = askWith(answer("auto_approve", 0.99));
    const result = await reviewNewTicket("b1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(result).toMatchObject({ substatus: "needs_escalated_review", jev: { category: "security", called: false } });
  });

  it("charges the call to the filer and links it to the ticket", async () => {
    await reviewNewTicket("b1", actor, { ask: askWith(answer("human_review")) });
    expect(budget.reserveLlmBudget).toHaveBeenCalledWith(expect.objectContaining({ actor, purpose: "idea_review", model: "typesafe/jev-1.14" }));
    expect(budget.settleLlmUsage).toHaveBeenCalledWith("u1", usage, expect.any(Date), 0.000022176);
    expect(budget.linkLlmUsageToTicket).toHaveBeenCalledWith(db, "u1", "b1");
  });

  it("leaves a ticket already judged as it is", async () => {
    held("needs_review", 1);
    const ask = askWith(answer("auto_approve", 0.99));
    await reviewNewTicket("b1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(db.bug.update).not.toHaveBeenCalled();
  });

  it("leaves a ticket that is no longer in Feedback as it is", async () => {
    state.ticket = freshTicket({ status: "open", substatus: "open" });
    const ask = askWith(answer("auto_approve", 0.99));
    await reviewNewTicket("b1", actor, { ask });
    expect(ask).not.toHaveBeenCalled();
    expect(db.bug.update).not.toHaveBeenCalled();
  });
});

describe("recordTicketReview", () => {
  it("opens a ticket held for review on the one approval it needs", async () => {
    held("needs_review", 1);
    const result = await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" });
    expect(result).toMatchObject({ substatus: "open", approvals: 1, needed: 1, approved: true });
    expect(state.ticket).toMatchObject({ status: "open", substatus: "open" });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.approved",
      payload: expect.objectContaining({ via: "review", approvedByUserIds: ["bob"], needed: 1 }),
    }));
  });

  it("needs two different people for escalated review", async () => {
    held("needs_escalated_review", 2);
    const first = await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" });
    expect(first).toMatchObject({ substatus: "needs_escalated_review", approvals: 1, needed: 2, approved: false });
    expect(state.ticket.status).toBe("feedback");
    const second = await recordTicketReview({ user: { id: "cara" }, bugId: "b1", decision: "approve" });
    expect(second).toMatchObject({ substatus: "open", approvals: 2, approved: true });
  });

  it("counts one person once: approving again changes nothing", async () => {
    held("needs_escalated_review", 2);
    await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" });
    const again = await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" });
    expect(again).toMatchObject({ substatus: "needs_escalated_review", approvals: 1, alreadyReviewed: true, approved: false });
    expect(db.issueReview.create).toHaveBeenCalledTimes(1);
    expect(state.ticket.status).toBe("feedback");
  });

  it("refuses a different decision from someone who already reviewed it", async () => {
    held("needs_escalated_review", 2);
    await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" });
    await expect(recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "reject" })).rejects.toMatchObject({
      status: 409, body: { error: "already_reviewed" },
    });
  });

  it("lets the filer approve their own ticket (#1643)", async () => {
    held("needs_review", 1);
    state.memberships.set("ada", { role: "member", hiddenTypeIds: [] });
    const result = await recordTicketReview({ user: { id: "ada" }, bugId: "b1", decision: "approve" });
    expect(result).toMatchObject({ substatus: "open", approvals: 1, needed: 1 });
    expect(db.issueReview.create).toHaveBeenCalledTimes(1);
  });

  it("lets the owner of the agent that filed it approve it too (#1643)", async () => {
    held("needs_review", 1, { reporterId: "agent-user", beneficiaryUserId: "agent-user", createdByAgentId: "a1", createdByOwnerId: "bob" });
    const result = await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" });
    expect(result).toMatchObject({ substatus: "open", approvals: 1 });
  });

  it("closes the ticket as rejected on one rejection, keeping the note as its evidence", async () => {
    held("needs_escalated_review", 2);
    const result = await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "reject", note: "Off topic for this project." });
    expect(result).toMatchObject({ substatus: "closed", approved: false });
    expect(state.ticket).toMatchObject({ status: "closed", substatus: "closed", closeReason: "rejected", closeEvidence: "Off topic for this project." });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({ type: "issue.closed" }));
  });

  it("refuses a ticket that is no longer in Feedback", async () => {
    state.ticket = freshTicket({ status: "open", substatus: "open" });
    await expect(recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" })).rejects.toMatchObject({ status: 409, body: { error: "already_approved" } });
  });

  it("refuses a member who may not see the ticket's category, and someone outside the project", async () => {
    held("needs_review", 1, { typeId: "t-secret" });
    await expect(recordTicketReview({ user: { id: "dan" }, bugId: "b1", decision: "approve" })).rejects.toMatchObject({ status: 403, body: { error: "category_not_allowed" } });
    await expect(recordTicketReview({ user: { id: "eve" }, bugId: "b1", decision: "approve" })).rejects.toMatchObject({ status: 403, body: { error: "not_a_member" } });
  });

  it("uses the count the ticket was held with, not today's setting", async () => {
    held("needs_review", 1);
    state.org = { reviewApprovalsNeeded: 3, escalatedReviewApprovalsNeeded: 4 };
    const result = await recordTicketReview({ user: { id: "bob" }, bugId: "b1", decision: "approve" });
    expect(result).toMatchObject({ substatus: "open", needed: 1 });
  });
});
