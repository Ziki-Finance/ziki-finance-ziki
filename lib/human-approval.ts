import { prisma } from "@/lib/prisma";
import type { Prisma, PrismaClient } from "@prisma/client";
import { IssueApiError } from "@/lib/agent-api/errors";
import { workflowFor } from "@/lib/workflow";
import {
  DEFAULT_HUMAN_APPROVAL_GUIDELINES,
  effectiveHumanApprovalGuidelines,
} from "@/lib/human-approval-defaults";

export { DEFAULT_HUMAN_APPROVAL_GUIDELINES, effectiveHumanApprovalGuidelines };

type Db = PrismaClient | Prisma.TransactionClient;

export type HumanApprovalTarget =
  | { kind: "idea"; id: string }
  | { kind: "issue"; id: string };

/**
 * `everyIdea: false` leaves out the approvals every idea needs (#workflow-gates), keeping only a flag's: for an idea a
 * person converts as vetted themself (a client picking a finding from their security report), which is that decision.
 */
export type HumanApprovalOptions = { everyIdea?: boolean };

export type HumanApprovalSummary = {
  required: boolean;
  reason: string | null;
  approvalsCount: number;
  rejectionsCount: number;
  needed: number;
  satisfied: boolean;
  approvedByUserIds: string[];
  rejectedByUserIds: string[];
};

/**
 * How many human approvals the idea or issue needs (#human-approval-gate, #workflow-gates): a flagged one needs the
 * project's `humanApprovalsNeeded` (or `needed`, when the caller has it), and every idea needs at least the project's
 * `ideaApprovalsNeeded`, flagged or not. It is required when flagged or when that count is above zero.
 */
export async function getHumanApprovalSummary(
  db: Db,
  target: HumanApprovalTarget,
  needed?: number,
  options: HumanApprovalOptions = {},
): Promise<HumanApprovalSummary> {
  const canQuery =
    target.kind === "idea"
      ? typeof db.idea?.findUnique === "function"
      : typeof db.bug?.findUnique === "function";

  const record = !canQuery
    ? null
    : target.kind === "idea"
      ? await db.idea.findUnique({
          where: { id: target.id },
          select: {
            projectId: true,
            requiresHumanApproval: true,
            humanApprovalReason: true,
            humanApprovals: { select: { userId: true, decision: true } },
          },
        })
      : await db.bug.findUnique({
          where: { id: target.id },
          select: {
            projectId: true,
            requiresHumanApproval: true,
            humanApprovalReason: true,
            humanApprovals: { select: { userId: true, decision: true } },
          },
        });

  const workflow = record ? await workflowFor(record.projectId, db) : null;
  const flaggedCount = needed ?? workflow?.humanApprovalsNeeded ?? 1;
  const requiredCount = Math.max(
    target.kind === "idea" && options.everyIdea !== false ? (workflow?.ideaApprovalsNeeded ?? 0) : 0,
    record?.requiresHumanApproval ? flaggedCount : 0,
  );
  const required = Boolean(record?.requiresHumanApproval) || requiredCount > 0;
  if (!record || !required) {
    return {
      required: false,
      reason: null,
      approvalsCount: 0,
      rejectionsCount: 0,
      needed: flaggedCount,
      satisfied: true,
      approvedByUserIds: [],
      rejectedByUserIds: [],
    };
  }

  const approvals = record.humanApprovals ?? [];
  const approvedByUserIds = approvals.filter((a) => a.decision === "approved").map((a) => a.userId);
  const rejectedByUserIds = approvals.filter((a) => a.decision === "rejected").map((a) => a.userId);
  const approvalsCount = approvedByUserIds.length;
  const rejectionsCount = rejectedByUserIds.length;
  const satisfied = approvalsCount >= requiredCount;

  return {
    required,
    reason: record.humanApprovalReason ?? null,
    approvalsCount,
    rejectionsCount,
    needed: requiredCount,
    satisfied,
    approvedByUserIds,
    rejectedByUserIds,
  };
}

/**
 * Throws 409 `human_approval_required` if the idea or issue needs human
 * approvals (`getHumanApprovalSummary`) and has fewer than it needs.
 */
export async function assertHumanApprovalSatisfied(
  db: Db,
  target: HumanApprovalTarget,
  needed?: number,
  options: HumanApprovalOptions = {},
): Promise<HumanApprovalSummary> {
  const summary = await getHumanApprovalSummary(db, target, needed, options);
  if (summary.required && !summary.satisfied) {
    const noun = target.kind === "idea" ? "idea" : "issue";
    const reason = summary.reason ? ` Reason: ${summary.reason}` : "";
    const message = `This ${noun} requires human approval (${summary.approvalsCount}/${summary.needed} human approvals so far).${reason}`;
    throw new IssueApiError(409, message, {
      error: "human_approval_required",
      message,
      approvalsCount: summary.approvalsCount,
      needed: summary.needed,
      reason: summary.reason,
    });
  }
  return summary;
}

/**
 * Returns whether a human user may approve/reject an idea or issue that needs it:
 * must be a member of the project (or org) and NOT the creator (`reporterId`).
 */
export async function canUserApproveHumanGate(
  db: Db,
  input: { userId: string; creatorId: string; organisationId: string; projectId: string },
): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  if (input.userId === input.creatorId) {
    return { allowed: false, reason: "The creator cannot approve their own human-approval gate." };
  }
  const [orgMember, projectMember] = await Promise.all([
    db.membership.findUnique({
      where: { organisationId_userId: { organisationId: input.organisationId, userId: input.userId } },
      select: { userId: true },
    }),
    db.projectMembership.findUnique({
      where: { projectId_userId: { projectId: input.projectId, userId: input.userId } },
      select: { id: true },
    }),
  ]);
  if (!orgMember && !projectMember) {
    return { allowed: false, reason: "Only project members can approve this gate." };
  }
  return { allowed: true };
}

/**
 * Records a human member's approval or rejection on an idea or issue that needs
 * it. When an issue has the approvals it needs, any open `human_approval`
 * escalations on that issue are resolved so the Inbox clears automatically. An
 * idea that waits for no votes becomes an issue once it has them (`convertReadyIdeas`).
 */
export async function recordHumanApproval(input: {
  userId: string;
  target: HumanApprovalTarget;
  decision: "approved" | "rejected";
  note?: string | null;
}): Promise<HumanApprovalSummary> {
  const cleanNote = input.note?.trim() || null;

  const summary = await prisma.$transaction(async (tx) => {
    const meta =
      input.target.kind === "idea"
        ? await tx.idea.findFirst({
            where: { id: input.target.id, isDeleted: false },
            select: { id: true, organisationId: true, projectId: true, reporterId: true },
          })
        : await tx.bug.findFirst({
            where: { id: input.target.id, isDeleted: false },
            select: { id: true, organisationId: true, projectId: true, reporterId: true },
          });

    if (!meta) {
      throw new IssueApiError(404, input.target.kind === "idea" ? "Idea not found." : "Issue not found.");
    }
    if (!(await getHumanApprovalSummary(tx, input.target)).required) {
      throw new IssueApiError(409, "This item does not require human approval.");
    }

    const eligibility = await canUserApproveHumanGate(tx, {
      userId: input.userId,
      creatorId: meta.reporterId,
      organisationId: meta.organisationId,
      projectId: meta.projectId,
    });
    if (!eligibility.allowed) {
      throw new IssueApiError(403, eligibility.reason);
    }

    if (input.target.kind === "idea") {
      await tx.humanApproval.upsert({
        where: { ideaId_userId: { ideaId: meta.id, userId: input.userId } },
        create: { ideaId: meta.id, userId: input.userId, decision: input.decision, note: cleanNote },
        update: { decision: input.decision, note: cleanNote },
      });
    } else {
      await tx.humanApproval.upsert({
        where: { bugId_userId: { bugId: meta.id, userId: input.userId } },
        create: { bugId: meta.id, userId: input.userId, decision: input.decision, note: cleanNote },
        update: { decision: input.decision, note: cleanNote },
      });
    }

    const summary = await getHumanApprovalSummary(tx, input.target);

    if (input.target.kind === "issue" && summary.satisfied) {
      await tx.agentQuestion.updateMany({
        where: {
          bugId: meta.id,
          answeredAt: null,
          body: { startsWith: "[human_approval]" },
        },
        data: {
          answeredAt: new Date(),
          answer: cleanNote ? `Approved by human (${summary.approvalsCount}/${summary.needed}): ${cleanNote}` : `Approved by human (${summary.approvalsCount}/${summary.needed}).`,
        },
      });
    }

    return summary;
  });
  if (input.target.kind === "idea" && input.decision === "approved" && summary.satisfied) {
    // Loaded here: ready-ideas converts through idea-verdicts, which imports this module.
    const { convertReadyIdeas } = await import("@/lib/projects/ready-ideas");
    await convertReadyIdeas({ ideaId: input.target.id }).catch(() => 0);
  }
  return summary;
}
