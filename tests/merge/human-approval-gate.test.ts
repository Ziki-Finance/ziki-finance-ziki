import { beforeEach, describe, expect, it, vi } from "vitest";
import { IssueApiError } from "@/lib/agent-api/errors";
import {
  DEFAULT_HUMAN_APPROVAL_GUIDELINES,
  effectiveHumanApprovalGuidelines,
  getHumanApprovalSummary,
  assertHumanApprovalSatisfied,
  canUserApproveHumanGate,
  recordHumanApproval,
} from "@/lib/human-approval";
import { DEFAULT_PROJECT_WORKFLOW, workflowGatesSchema, workflowValues } from "@/lib/workflow-config";

const ideaFindUnique = vi.hoisted(() => vi.fn());
const ideaFindFirst = vi.hoisted(() => vi.fn());
const bugFindUnique = vi.hoisted(() => vi.fn());
const bugFindFirst = vi.hoisted(() => vi.fn());
const membershipFindUnique = vi.hoisted(() => vi.fn());
const projectMembershipFindUnique = vi.hoisted(() => vi.fn());
const humanApprovalUpsert = vi.hoisted(() => vi.fn());
const agentQuestionUpdateMany = vi.hoisted(() => vi.fn());
const workflowFor = vi.hoisted(() => vi.fn());

const tx = vi.hoisted(() => ({
  idea: { findUnique: ideaFindUnique, findFirst: ideaFindFirst },
  bug: { findUnique: bugFindUnique, findFirst: bugFindFirst },
  membership: { findUnique: membershipFindUnique },
  projectMembership: { findUnique: projectMembershipFindUnique },
  humanApproval: { upsert: humanApprovalUpsert },
  agentQuestion: { updateMany: agentQuestionUpdateMany },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    ...tx,
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  },
}));

vi.mock("@/lib/workflow", () => ({
  workflowFor,
}));

vi.mock("@/lib/projects/ready-ideas", () => ({ convertReadyIdeas: vi.fn(async () => 0) }));

describe("Human Approval Gate (Criticality Policy)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workflowFor.mockResolvedValue({ ...DEFAULT_PROJECT_WORKFLOW, humanApprovalsNeeded: 1 });
  });

  it("uses DEFAULT_HUMAN_APPROVAL_GUIDELINES when custom text is null or blank, and preserves custom text", () => {
    expect(effectiveHumanApprovalGuidelines(null)).toBe(DEFAULT_HUMAN_APPROVAL_GUIDELINES);
    expect(effectiveHumanApprovalGuidelines("   ")).toBe(DEFAULT_HUMAN_APPROVAL_GUIDELINES);
    expect(effectiveHumanApprovalGuidelines("Block all auth changes")).toBe("Block all auth changes");
  });

  it("defaults humanApprovalsNeeded to 1 for a project with no row, and takes 0 (off) to 10 (#workflow-gates)", () => {
    expect(workflowValues(null).humanApprovalsNeeded).toBe(1);
    expect(workflowValues({ humanApprovalsNeeded: 2 }).humanApprovalsNeeded).toBe(2);
    for (const value of [0, 2, 10, null]) expect(workflowGatesSchema.safeParse({ humanApprovalsNeeded: value }).success).toBe(true);
    for (const value of [-1, 11]) expect(workflowGatesSchema.safeParse({ humanApprovalsNeeded: value }).success).toBe(false);
  });

  it("holds every idea for the project's idea approvals, flagged or not, but not an issue (#workflow-gates)", async () => {
    workflowFor.mockResolvedValue({ ...DEFAULT_PROJECT_WORKFLOW, ideaApprovalsNeeded: 2, humanApprovalsNeeded: 1 });
    ideaFindUnique.mockResolvedValue({ projectId: "proj-1", requiresHumanApproval: false, humanApprovalReason: null, humanApprovals: [{ userId: "user-2", decision: "approved" }] });
    await expect(assertHumanApprovalSatisfied(tx as never, { kind: "idea", id: "idea-1" })).rejects.toMatchObject({
      status: 409,
      body: expect.objectContaining({ error: "human_approval_required", approvalsCount: 1, needed: 2 }),
    });
    // A person converting it as vetted themself is that decision; a flag would still hold it.
    await expect(assertHumanApprovalSatisfied(tx as never, { kind: "idea", id: "idea-1" }, undefined, { everyIdea: false })).resolves.toMatchObject({ required: false, satisfied: true });

    bugFindUnique.mockResolvedValue({ projectId: "proj-1", requiresHumanApproval: false, humanApprovalReason: null, humanApprovals: [] });
    await expect(assertHumanApprovalSatisfied(tx as never, { kind: "issue", id: "bug-1" })).resolves.toMatchObject({ required: false, satisfied: true });
  });

  it("lets a member approve an unflagged idea that the idea approvals hold, but never its filer", async () => {
    workflowFor.mockResolvedValue({ ...DEFAULT_PROJECT_WORKFLOW, ideaApprovalsNeeded: 1 });
    ideaFindFirst.mockResolvedValue({ id: "idea-1", organisationId: "org-1", projectId: "proj-1", reporterId: "user-1" });
    ideaFindUnique.mockResolvedValue({ projectId: "proj-1", requiresHumanApproval: false, humanApprovalReason: null, humanApprovals: [] });
    membershipFindUnique.mockResolvedValue({ userId: "user-2" });
    projectMembershipFindUnique.mockResolvedValue(null);
    humanApprovalUpsert.mockResolvedValue({});
    await expect(recordHumanApproval({ userId: "user-2", target: { kind: "idea", id: "idea-1" }, decision: "approved" })).resolves.toMatchObject({ required: true });
    expect(humanApprovalUpsert).toHaveBeenCalledTimes(1);
    await expect(recordHumanApproval({ userId: "user-1", target: { kind: "idea", id: "idea-1" }, decision: "approved" })).rejects.toMatchObject({ status: 403 });
    // Off (0): nothing to approve.
    workflowFor.mockResolvedValue({ ...DEFAULT_PROJECT_WORKFLOW, ideaApprovalsNeeded: 0 });
    await expect(recordHumanApproval({ userId: "user-2", target: { kind: "idea", id: "idea-1" }, decision: "approved" })).rejects.toMatchObject({ status: 409 });
  });

  it("allows normal bug fixes without human approval", async () => {
    bugFindUnique.mockResolvedValue({
      projectId: "proj-1",
      requiresHumanApproval: false,
      humanApprovalReason: null,
      humanApprovals: [],
    });

    const summary = await assertHumanApprovalSatisfied(tx as never, { kind: "issue", id: "bug-1" });
    expect(summary.required).toBe(false);
    expect(summary.satisfied).toBe(true);
  });

  it("blocks flagged ideas until humanApprovalsNeeded human approvals are recorded", async () => {
    ideaFindUnique.mockResolvedValue({
      projectId: "proj-1",
      requiresHumanApproval: true,
      humanApprovalReason: "Changes default navigation tab",
      humanApprovals: [{ userId: "user-2", decision: "approved" }],
    });

    await expect(assertHumanApprovalSatisfied(tx as never, { kind: "idea", id: "idea-1" }, 2)).rejects.toMatchObject({
      status: 409,
      body: expect.objectContaining({
        error: "human_approval_required",
        approvalsCount: 1,
        needed: 2,
      }),
    });

    const satisfied = await assertHumanApprovalSatisfied(tx as never, { kind: "idea", id: "idea-1" }, 1);
    expect(satisfied.satisfied).toBe(true);
    expect(satisfied.approvalsCount).toBe(1);
  });

  it("prevents the creator or non-members from approving the human gate", async () => {
    const creatorCheck = await canUserApproveHumanGate(tx as never, {
      userId: "user-1",
      creatorId: "user-1",
      organisationId: "org-1",
      projectId: "proj-1",
    });
    expect(creatorCheck).toEqual({
      allowed: false,
      reason: "The creator cannot approve their own human-approval gate.",
    });

    membershipFindUnique.mockResolvedValue(null);
    projectMembershipFindUnique.mockResolvedValue(null);
    const nonMemberCheck = await canUserApproveHumanGate(tx as never, {
      userId: "user-3",
      creatorId: "user-1",
      organisationId: "org-1",
      projectId: "proj-1",
    });
    expect(nonMemberCheck).toEqual({
      allowed: false,
      reason: "Only project members can approve this gate.",
    });
  });

  it("records human approval on a flagged issue and resolves open human_approval escalations when threshold is met", async () => {
    bugFindFirst.mockResolvedValue({
      id: "bug-1",
      organisationId: "org-1",
      projectId: "proj-1",
      reporterId: "user-1",
      requiresHumanApproval: true,
    });
    membershipFindUnique.mockResolvedValue({ userId: "user-2" });
    projectMembershipFindUnique.mockResolvedValue(null);
    bugFindUnique.mockResolvedValue({
      projectId: "proj-1",
      requiresHumanApproval: true,
      humanApprovalReason: "UI redesign",
      humanApprovals: [{ userId: "user-2", decision: "approved" }],
    });

    const summary = await recordHumanApproval({
      userId: "user-2",
      target: { kind: "issue", id: "bug-1" },
      decision: "approved",
      note: "Looks good",
    });

    expect(humanApprovalUpsert).toHaveBeenCalledTimes(1);
    expect(summary.satisfied).toBe(true);
    expect(agentQuestionUpdateMany).toHaveBeenCalledWith({
      where: {
        bugId: "bug-1",
        answeredAt: null,
        body: { startsWith: "[human_approval]" },
      },
      data: expect.objectContaining({
        answer: expect.stringContaining("Approved by human (1/1)"),
      }),
    });
  });

  it("rejects recordHumanApproval with 403 when the creator tries to approve their own item", async () => {
    ideaFindFirst.mockResolvedValue({
      id: "idea-1",
      organisationId: "org-1",
      projectId: "proj-1",
      reporterId: "user-1",
      requiresHumanApproval: true,
    });

    await expect(
      recordHumanApproval({
        userId: "user-1",
        target: { kind: "idea", id: "idea-1" },
        decision: "approved",
      }),
    ).rejects.toBeInstanceOf(IssueApiError);
  });

  it("counts only approved decisions toward humanApprovalsNeeded", async () => {
    bugFindUnique.mockResolvedValue({
      projectId: "proj-1",
      requiresHumanApproval: true,
      humanApprovalReason: "Auth flow change",
      humanApprovals: [
        { userId: "user-2", decision: "rejected" },
        { userId: "user-3", decision: "approved" },
      ],
    });

    const summary = await getHumanApprovalSummary(tx as never, { kind: "issue", id: "bug-1" }, 2);
    expect(summary.approvalsCount).toBe(1);
    expect(summary.rejectionsCount).toBe(1);
    expect(summary.satisfied).toBe(false);
  });
});
