import { marketingIdeaFieldsSchema } from "@/lib/validations/marketing";
import { reopenSubstatus, trackRules } from "@/lib/marketing/track";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentContext } from "@/lib/agents/require-agent";
import { resetWorkflowCache } from "@/lib/workflow";
import { DEFAULT_PROJECT_WORKFLOW } from "@/lib/workflow-config";

/** Turning an idea into an issue, or rejecting it (#idea-table, #jev-review): conversion at Requires confirmation (Open for marketing), already-vetted filings, and a rejection in review. Ideas take no votes. */
const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  idea: { update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  bug: { create: vi.fn(), update: vi.fn() },
  issueClaim: { count: vi.fn(async () => 0), create: vi.fn(async () => ({ id: "c1" })) },
  user: { findUnique: vi.fn(async () => ({ name: "Ada" })) },
  bugActivity: { createMany: vi.fn() },
  attachment: { updateMany: vi.fn() },
  comment: { updateMany: vi.fn() },
  commentVote: { updateMany: vi.fn() },
  securityFinding: { updateMany: vi.fn() },
  projectWorkflow: { findUnique: vi.fn() },
  // #1573: the idea's priority votes move to the issue, which recounts them.
  priorityVote: { updateMany: vi.fn(async () => ({ count: 0 })), findMany: vi.fn(async () => []) },
}));
const publish = vi.hoisted(() => vi.fn());
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/agent-api/events", () => ({ publish }));
vi.mock("@/lib/agents/audit", () => ({ audit }));

import { convertClientVettedIdea, convertLocked, convertVettedIdea, rejectLocked } from "@/lib/agent-api/idea-decisions";

/** The locked idea row (#idea-table): ideas have their own table, numbers and status. */
const idea = (overrides: Record<string, unknown> = {}) => ({
  id: "i1",
  number: 7,
  organisationId: "t1",
  projectId: "p1",
  status: "open", substatus: "open",
  track: "product",
  source: "internal",
  reviewState: null,
  reviewApprovalsNeeded: null,
  reporterId: "ada",
  beneficiaryUserId: "ada",
  createdByOwnerId: "ada",
  ...overrides,
});

const report = {
  title: "Show an icon for the activity log",
  summary: "The activity list is long and hard to scan without an icon.",
  description: "The activity list is long.",
  typeId: null,
  proofLinks: [],
  reporterId: "ada",
  beneficiaryUserId: "ada",
  createdByAgentId: "agent-ada",
};


beforeEach(() => {
  vi.clearAllMocks();
  resetWorkflowCache();
  db.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(db));
  db.$queryRaw.mockResolvedValue([idea()]);
  db.projectWorkflow.findUnique.mockResolvedValue(null);
  db.idea.findUniqueOrThrow.mockResolvedValue(report);
  // No human approval needed unless a test says so (#human-approval-gate).
  db.idea.findUnique.mockResolvedValue(null);
  db.bug.create.mockResolvedValue({ id: "b9", number: 42 });
});

describe("convertLocked", () => {
  const scope = { organisationId: "t1", projectId: "p1" };
  const locked = (overrides: Record<string, unknown> = {}) => ({ ...idea(), reviewState: null, reviewApprovalsNeeded: null, ...overrides }) as never;
  const by = { userId: "bob", agentId: null };

  it("creates the issue from the idea's report, moves its files, and marks the idea converted", async () => {
    const result = await convertLocked(db as never, scope, locked({ reviewState: "needs_review" }), by, { via: "review", approvedByUserIds: ["bob"], needed: 1 });
    expect(result).toMatchObject({ ideaId: "i1", ideaNumber: 7, issueId: "b9", issueNumber: 42 });
    expect(db.bug.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        organisationId: "t1",
        projectId: "p1",
        title: report.title,
        summary: report.summary,
        description: report.description,
        reporterId: "ada",
        beneficiaryUserId: "ada",
        createdByAgentId: "agent-ada",
        status: "open", substatus: "requires_confirmation",
      }),
    }));
    expect(db.attachment.updateMany).toHaveBeenCalledWith({ where: { ideaId: "i1" }, data: { bugId: "b9" } });
    // An idea that went through review is live once it converts (#jev-review).
    expect(db.idea.update).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "converted", convertedAt: expect.any(Date), convertedByAgentId: null, issueId: "b9", reviewState: "live" },
    });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.converted",
      bugId: "b9",
      payload: expect.objectContaining({ ideaId: "i1", issueId: "b9", issueNumber: 42, via: "review", approvedByUserIds: ["bob"] }),
    }));
  });

  it("converts marketing ideas straight to Open", async () => {
    const result = await convertLocked(db as never, scope, locked({ track: "marketing", reviewState: "needs_review" }), by);
    expect(result).toMatchObject({ issueId: "b9", issueNumber: 42 });
    expect(db.bug.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ track: "marketing", status: "open", substatus: "open" }),
    }));
  });

  it("holds an idea from before review that a filer flagged, until the project's number of people approve it (#human-approval-gate)", async () => {
    db.projectWorkflow.findUnique.mockResolvedValue({ ...DEFAULT_PROJECT_WORKFLOW, humanApprovalsNeeded: 2 });
    const held = (decisions: Array<"approved" | "rejected">) => ({
      projectId: "p1", humanApprovalKind: "design_change", humanApprovalReason: "Changes the layout.",
      humanApprovals: decisions.map((decision, n) => ({ userId: `u${n}`, decision })),
    });
    db.idea.findUnique.mockResolvedValue(held(["approved", "rejected"]));
    await expect(convertLocked(db as never, scope, locked(), by)).rejects.toMatchObject({
      status: 409, body: { error: "human_approval_required", kind: "design_change", approvalsCount: 1, needed: 2 },
    });
    expect(db.bug.create).not.toHaveBeenCalled();
    db.idea.findUnique.mockResolvedValue(held(["approved", "rejected", "approved"]));
    await expect(convertLocked(db as never, scope, locked(), by)).resolves.toMatchObject({ issueId: "b9" });
  });

  it("doesn't ask the older human approval gate about an idea that went through review", async () => {
    db.projectWorkflow.findUnique.mockResolvedValue({ ...DEFAULT_PROJECT_WORKFLOW, humanApprovalsNeeded: 2 });
    db.idea.findUnique.mockResolvedValue({ projectId: "p1", humanApprovalKind: "design_change", humanApprovalReason: "Layout.", humanApprovals: [] });
    await expect(convertLocked(db as never, scope, locked({ reviewState: "needs_review" }), by)).resolves.toMatchObject({ issueId: "b9" });
  });
});

describe("rejectLocked", () => {
  it("rejects an idea in review with the reviewer's note, and says who", async () => {
    const scope = { organisationId: "t1", projectId: "p1" };
    const locked = { ...idea(), reviewState: "needs_escalated_review", reviewApprovalsNeeded: 2 } as never;
    const result = await rejectLocked(db as never, scope, locked, { userId: "bob", agentId: null }, "Off topic.", { via: "review", rejectedByUserId: "bob" });
    expect(result).toMatchObject({ status: "rejected", rejectReason: "Off topic." });
    expect(db.idea.update).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: { status: "rejected", rejectedAt: expect.any(Date), rejectedByAgentId: null, rejectReason: "Off topic.", reviewState: "rejected" },
    });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "idea.rejected",
      payload: expect.objectContaining({ rejectReason: "Off topic.", via: "review", rejectedByUserId: "bob" }),
    }));
  });
});

/**
 * Already vetted (#vetted-start-now): an idea its owner says was vetted becomes an issue at once that counts as
 * confirmed, and the agent that filed it holds it In progress, with no review or confirmations.
 */
describe("convertVettedIdea", () => {
  const owner: AgentContext = { agentId: "agent-ada", name: "ada", ownerId: "ada", organisationId: "t1", level: "working", burst: false, keyId: "k1" };

  it("makes a confirmed issue the filing agent holds at once, In progress", async () => {
    db.$queryRaw.mockResolvedValue([idea()]);
    const result = await convertVettedIdea(db as never, owner, "p1", "i1", "Approved by Mark, sheet row 42");
    expect(result).toMatchObject({ ideaId: "i1", issueId: "b9", issueNumber: 42, claimId: "c1", claimStatus: "active" });
    expect(result.claimedAt).toEqual(expect.any(String));
    expect(db.bug.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        vettedAt: expect.any(Date),
        activities: { create: expect.objectContaining({ summary: expect.stringContaining("marked already vetted: Approved by Mark, sheet row 42"), metadata: { fromIdea: 7, vettedNote: "Approved by Mark, sheet row 42" } }) },
      }),
    }));
    // The filer's agent holds it: an active claim, its clocks running (#claims).
    expect(db.issueClaim.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ bugId: "b9", beneficiaryUserId: "ada", agentId: "agent-ada", status: "active", claimedAt: expect.any(Date), clockStartedAt: expect.any(Date) }),
    }));
    expect(db.bug.update).toHaveBeenCalledWith({ where: { id: "b9" }, data: expect.objectContaining({ assigneeId: "ada", status: "in_progress", substatus: "in_progress" }) });
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.converted",
      payload: expect.objectContaining({ via: "already_vetted", decidedByUserId: "ada", vettedNote: "Approved by Mark, sheet row 42" }),
    }));
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "claim.accepted",
      payload: expect.objectContaining({ claimId: "c1", issueId: "b9", beneficiaryUserId: "ada", via: "already_vetted" }),
    }));
  });

  it("holds the vetted issue however much work its owner already holds (no per-project limit)", async () => {
    db.$queryRaw.mockResolvedValue([idea()]);
    db.issueClaim.count.mockResolvedValue(80);
    await expect(convertVettedIdea(db as never, owner, "p1", "i1", "Approved by Mark")).resolves.toMatchObject({ claimStatus: "active" });
    expect(db.issueClaim.create).toHaveBeenCalled();
  });

  it("does not convert an idea that is not open", async () => {
    db.$queryRaw.mockResolvedValue([idea({ status: "rejected" })]);
    await expect(convertVettedIdea(db as never, owner, "p1", "i1", "Approved by Mark")).rejects.toMatchObject({ status: 409, body: { error: "idea_rejected" } });
    expect(db.bug.create).not.toHaveBeenCalled();
  });
});

describe("convertClientVettedIdea", () => {
  it("opens a vetted issue and links the private finding without inventing an agent claim", async () => {
    db.$queryRaw.mockResolvedValue([idea()]);
    await convertClientVettedIdea(db as never, { organisationId: "t1", projectId: "p1" }, "i1", "ada");

    expect(db.bug.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ substatus: "open", vettedAt: expect.any(Date) }),
    }));
    expect(db.securityFinding.updateMany).toHaveBeenCalledWith({
      where: { ideaId: "i1" }, data: { bugId: "b9" },
    });
    expect(db.issueClaim.create).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith(db, expect.objectContaining({
      type: "issue.converted", actorAgentId: null,
      payload: expect.objectContaining({ via: "already_vetted", decidedByAgentId: null }),
    }));
  });
});

describe("the marketing track at conversion", () => {
  it("skips confirmation for marketing and keeps it for product", () => {
    expect(trackRules("marketing").convertsTo).toBe("open");
    expect(trackRules("product").convertsTo).toBe("requires_confirmation");
  });

  it("reopens marketing work to Open, with no confirmation step to return to", () => {
    expect(reopenSubstatus("marketing", false)).toBe("open");
    expect(reopenSubstatus("product", false)).toBe("requires_confirmation");
    expect(reopenSubstatus("product", true)).toBe("open");
  });

  it("refuses a marketing idea that doesn't say why it is worth doing", () => {
    expect(marketingIdeaFieldsSchema.safeParse({ track: "marketing" }).success).toBe(false);
    expect(marketingIdeaFieldsSchema.safeParse({ track: "marketing", rationale: "   " }).success).toBe(false);
    expect(marketingIdeaFieldsSchema.safeParse({ track: "marketing", rationale: "People keep asking." }).success).toBe(true);
  });
});

describe("demoting an issue back to its idea (#801)", () => {
  const fresh = { substatus: "requires_confirmation", confirmations: 0, claims: 0, pullRequestUrl: null, pullRequestReports: 0 };

  it("allows it only while nothing depends on the issue", async () => {
    const { demoteBlockers } = await import("@/lib/agent-api/demote-issue");
    expect(demoteBlockers(fresh)).toEqual([]);
    expect(demoteBlockers({ ...fresh, substatus: "open" })).toEqual(["not_requires_confirmation"]);
    expect(demoteBlockers({ ...fresh, confirmations: 1, claims: 1 })).toEqual(["confirmations", "claim"]);
    expect(demoteBlockers({ ...fresh, pullRequestUrl: "https://github.com/o/r/pull/1" })).toEqual(["pull_request"]);
    expect(demoteBlockers({ ...fresh, pullRequestReports: 1 })).toEqual(["pull_request"]);
  });
});
