import { beforeEach, describe, expect, it, vi } from "vitest";
import { IssueApiError } from "@/lib/agent-api/errors";
import {
  DEFAULT_HUMAN_APPROVAL_RULES_TEXT,
  effectiveHumanApprovalRules,
  getHumanApprovalSummary,
  assertHumanApprovalSatisfied,
  canUserApproveHumanGate,
  recordHumanApproval,
} from "@/lib/human-approval";
import { DEFAULT_PROJECT_WORKFLOW, workflowSettingsSchema, workflowValues } from "@/lib/workflow-config";

const ideaFindUnique = vi.hoisted(() => vi.fn());
const ideaFindFirst = vi.hoisted(() => vi.fn());
const bugFindUnique = vi.hoisted(() => vi.fn());
const bugFindFirst = vi.hoisted(() => vi.fn());
const membershipFindUnique = vi.hoisted(() => vi.fn());
const projectMembershipFindUnique = vi.hoisted(() => vi.fn());
const humanApprovalUpsert = vi.hoisted(() => vi.fn());
const workflowFor = vi.hoisted(() => vi.fn());

const tx = vi.hoisted(() => ({
  idea: { findUnique: ideaFindUnique, findFirst: ideaFindFirst },
  bug: { findUnique: bugFindUnique, findFirst: bugFindFirst },
  membership: { findUnique: membershipFindUnique },
  projectMembership: { findUnique: projectMembershipFindUnique },
  humanApproval: { upsert: humanApprovalUpsert },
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

describe("Human Approval Gate (Criticality Policy)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workflowFor.mockResolvedValue({ ...DEFAULT_PROJECT_WORKFLOW, humanApprovalsNeeded: 1 });
  });

  it("keeps the default rules in force and adds the organisation's, then the project's, by source", () => {
    expect(effectiveHumanApprovalRules({ organisation: "  ", project: null })).toMatchObject({ organisation: null, project: null, text: expect.stringContaining(DEFAULT_HUMAN_APPROVAL_RULES_TEXT) });
    const rules = effectiveHumanApprovalRules({ organisation: "Org rule", project: "Project rule" });
    expect(rules.text.indexOf(DEFAULT_HUMAN_APPROVAL_RULES_TEXT)).toBeLessThan(rules.text.indexOf("Org rule"));
    expect(rules.text.indexOf("Org rule")).toBeLessThan(rules.text.indexOf("Project rule"));
  });

  it("defaults humanApprovalsNeeded to the organisation's, then 1, and validates bounds 1..10", () => {
    expect(workflowValues(null).humanApprovalsNeeded).toBe(1);
    expect(workflowValues({ humanApprovalsNeeded: 2 }).humanApprovalsNeeded).toBe(2);
    expect(workflowValues({ humanApprovalsNeeded: null }, 3).humanApprovalsNeeded).toBe(3);

    const valid = workflowSettingsSchema.safeParse({
      ...DEFAULT_PROJECT_WORKFLOW,
      humanApprovalsNeeded: 2,
    });
    expect(valid.success).toBe(true);

    const invalidZero = workflowSettingsSchema.safeParse({
      ...DEFAULT_PROJECT_WORKFLOW,
      humanApprovalsNeeded: 0,
    });
    expect(invalidZero.success).toBe(false);
  });

  it("allows normal bug fixes without human approval", async () => {
    bugFindUnique.mockResolvedValue({
      projectId: "proj-1",
      humanApprovalKind: null,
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
      humanApprovalKind: "design_change",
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

  it("lets the creator approve their own item, and refuses non-members", async () => {
    membershipFindUnique.mockResolvedValue({ userId: "user-1" });
    projectMembershipFindUnique.mockResolvedValue(null);
    const creatorCheck = await canUserApproveHumanGate(tx as never, {
      userId: "user-1",
      organisationId: "org-1",
      projectId: "proj-1",
    });
    expect(creatorCheck).toEqual({ allowed: true });

    membershipFindUnique.mockResolvedValue(null);
    projectMembershipFindUnique.mockResolvedValue(null);
    const nonMemberCheck = await canUserApproveHumanGate(tx as never, {
      userId: "user-3",
      organisationId: "org-1",
      projectId: "proj-1",
    });
    expect(nonMemberCheck).toEqual({
      allowed: false,
      reason: "Only project members can approve this gate.",
    });
  });

  it("records human approval on a flagged issue and is satisfied when the threshold is met", async () => {
    bugFindFirst.mockResolvedValue({
      id: "bug-1",
      organisationId: "org-1",
      projectId: "proj-1",
      humanApprovalKind: "other",
    });
    membershipFindUnique.mockResolvedValue({ userId: "user-2" });
    projectMembershipFindUnique.mockResolvedValue(null);
    bugFindUnique.mockResolvedValue({
      projectId: "proj-1",
      humanApprovalKind: "other",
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
  });

  it("lets the person who filed an idea approve it themself, which releases it at the default of one approval", async () => {
    ideaFindFirst.mockResolvedValue({
      id: "idea-1",
      organisationId: "org-1",
      projectId: "proj-1",
      humanApprovalKind: "other",
    });
    membershipFindUnique.mockResolvedValue({ userId: "user-1" });
    projectMembershipFindUnique.mockResolvedValue(null);
    ideaFindUnique.mockResolvedValue({
      projectId: "proj-1",
      humanApprovalKind: "other",
      humanApprovalReason: "New page",
      humanApprovals: [{ userId: "user-1", decision: "approved" }],
    });

    const summary = await recordHumanApproval({
      userId: "user-1",
      target: { kind: "idea", id: "idea-1" },
      decision: "approved",
    });
    expect(humanApprovalUpsert).toHaveBeenCalled();
    expect(summary.satisfied).toBe(true);
  });

  it("counts only approved decisions toward humanApprovalsNeeded", async () => {
    bugFindUnique.mockResolvedValue({
      projectId: "proj-1",
      humanApprovalKind: "other",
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
