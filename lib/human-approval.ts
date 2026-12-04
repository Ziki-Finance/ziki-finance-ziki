import { prisma } from "@/lib/prisma";
import type { HumanApprovalKind, Prisma, PrismaClient } from "@prisma/client";
import { IssueApiError } from "@/lib/agent-api/errors";
import { workflowFor } from "@/lib/workflow";
import {
  DEFAULT_HUMAN_APPROVAL_RULES_TEXT,
  HUMAN_APPROVAL_JUDGEMENTS,
  effectiveHumanApprovalRules,
  humanApprovalLabel,
  type HumanApprovalJudgement,
  type HumanApprovalRules,
} from "@/lib/human-approval-defaults";

export { DEFAULT_HUMAN_APPROVAL_RULES_TEXT, effectiveHumanApprovalRules };

type Db = PrismaClient | Prisma.TransactionClient;

export type HumanApprovalTarget =
  | { kind: "idea"; id: string }
  | { kind: "issue"; id: string };

export type HumanApprovalSummary = {
  /** True when it needs human approval of some kind (`kind` is set). */
  required: boolean;
  /** The kind it needs, or null. */
  kind: HumanApprovalKind | null;
  /** "Needs human approval · Design change", or null. */
  label: string | null;
  reason: string | null;
  approvalsCount: number;
  rejectionsCount: number;
  needed: number;
  satisfied: boolean;
  approvedByUserIds: string[];
  rejectedByUserIds: string[];
};

export async function getHumanApprovalSummary(
  db: Db,
  target: HumanApprovalTarget,
  needed?: number,
): Promise<HumanApprovalSummary> {
  const canQuery =
    target.kind === "idea"
      ? typeof db.idea?.findUnique === "function"
      : typeof db.bug?.findUnique === "function";

  const select = {
    projectId: true,
    humanApprovalKind: true,
    humanApprovalReason: true,
    humanApprovals: { select: { userId: true, decision: true } },
  } as const;
  const record = !canQuery
    ? null
    : target.kind === "idea"
      ? await db.idea.findUnique({ where: { id: target.id }, select })
      : await db.bug.findUnique({ where: { id: target.id }, select });

  if (!record || !record.humanApprovalKind) {
    return {
      required: false,
      kind: null,
      label: null,
      reason: null,
      approvalsCount: 0,
      rejectionsCount: 0,
      needed: needed ?? 1,
      satisfied: true,
      approvedByUserIds: [],
      rejectedByUserIds: [],
    };
  }

  const requiredCount = needed ?? (await workflowFor(record.projectId, db)).humanApprovalsNeeded;
  const approvals = record.humanApprovals ?? [];
  const approvedByUserIds = approvals.filter((a) => a.decision === "approved").map((a) => a.userId);
  const rejectedByUserIds = approvals.filter((a) => a.decision === "rejected").map((a) => a.userId);
  const approvalsCount = approvedByUserIds.length;

  return {
    required: true,
    kind: record.humanApprovalKind,
    label: humanApprovalLabel(record.humanApprovalKind),
    reason: record.humanApprovalReason ?? null,
    approvalsCount,
    rejectionsCount: rejectedByUserIds.length,
    needed: requiredCount,
    // A rejection keeps it held; only enough approvals release it.
    satisfied: approvalsCount >= requiredCount,
    approvedByUserIds,
    rejectedByUserIds,
  };
}

/**
 * The one check every conversion and merge goes through: throws 409 `human_approval_required` if the idea or issue
 * needs human approval and has fewer than `humanApprovalsNeeded` approvals.
 */
export async function assertHumanApprovalSatisfied(
  db: Db,
  target: HumanApprovalTarget,
  needed?: number,
): Promise<HumanApprovalSummary> {
  const summary = await getHumanApprovalSummary(db, target, needed);
  if (summary.required && !summary.satisfied) {
    const noun = target.kind === "idea" ? "idea" : "issue";
    const reason = summary.reason ? ` Reason: ${summary.reason}` : "";
    const message = `This ${noun} is held: ${summary.label} (${summary.approvalsCount}/${summary.needed} human approvals so far).${reason}`;
    throw new IssueApiError(409, message, {
      error: "human_approval_required",
      message,
      kind: summary.kind,
      approvalsCount: summary.approvalsCount,
      needed: summary.needed,
      reason: summary.reason,
    });
  }
  return summary;
}

/**
 * The rules an agent judges against for one project: the defaults, the organisation's and the project's, labelled by
 * source. A test double without the project delegate gets the defaults.
 */
export async function humanApprovalRulesFor(projectId: string, db: Db = prisma): Promise<HumanApprovalRules> {
  const delegate = (db as { project?: { findUnique?: unknown } }).project;
  if (typeof delegate?.findUnique !== "function") return effectiveHumanApprovalRules({});
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { name: true, humanApprovalRules: true, organisation: { select: { name: true, humanApprovalRules: true } } },
  });
  return effectiveHumanApprovalRules({
    organisation: project?.organisation.humanApprovalRules,
    organisationName: project?.organisation.name,
    project: project?.humanApprovalRules,
    projectName: project?.name,
  });
}

/** The judgement every idea verdict and agent filing carries: a kind or `none`, and which rule applies when it is a kind. */
export type HumanApprovalJudgementInput = { humanApproval?: HumanApprovalJudgement; humanApprovalReason?: string };

/**
 * Refuses a verdict or filing without its human approval judgement (422 `human_approval_judgement_required`), or one
 * that flags a kind without saying which rule applies. The error carries the project's rules, so the agent can judge.
 * Returns the kind to record, or null for `none`.
 */
export async function requireHumanApprovalJudgement(
  input: HumanApprovalJudgementInput,
  projectId: string,
  db: Db = prisma,
): Promise<{ kind: HumanApprovalKind | null; reason: string | null }> {
  if (input.humanApproval && input.humanApproval !== "none") {
    if (input.humanApprovalReason) return { kind: input.humanApproval, reason: input.humanApprovalReason };
    const rules = await humanApprovalRulesFor(projectId, db);
    const message = `humanApproval is ${input.humanApproval}: say which rule applies in humanApprovalReason (3–500 characters).\n\n${rules.text}`;
    throw new IssueApiError(422, message, { error: "human_approval_reason_required", message, field: "humanApprovalReason", rules });
  }
  if (input.humanApproval === "none") return { kind: null, reason: null };
  const rules = await humanApprovalRulesFor(projectId, db);
  const message = `Judge whether this idea needs human approval: send humanApproval, one of ${HUMAN_APPROVAL_JUDGEMENTS.map((value) => `"${value}"`).join(", ")}, against these rules (and humanApprovalReason naming the rule when it isn't "none").\n\n${rules.text}`;
  throw new IssueApiError(422, message, { error: "human_approval_judgement_required", message, field: "humanApproval", rules });
}

/**
 * Returns whether a human user may approve/reject a flagged idea or issue:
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
 * Records a human member's approval or rejection on a flagged idea or issue.
 */
export async function recordHumanApproval(input: {
  userId: string;
  target: HumanApprovalTarget;
  decision: "approved" | "rejected";
  note?: string | null;
}): Promise<HumanApprovalSummary> {
  const cleanNote = input.note?.trim() || null;

  return prisma.$transaction(async (tx) => {
    const meta =
      input.target.kind === "idea"
        ? await tx.idea.findFirst({
            where: { id: input.target.id, isDeleted: false },
            select: { id: true, organisationId: true, projectId: true, reporterId: true, humanApprovalKind: true },
          })
        : await tx.bug.findFirst({
            where: { id: input.target.id, isDeleted: false },
            select: { id: true, organisationId: true, projectId: true, reporterId: true, humanApprovalKind: true },
          });

    if (!meta) {
      throw new IssueApiError(404, input.target.kind === "idea" ? "Idea not found." : "Issue not found.");
    }
    if (!meta.humanApprovalKind) {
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

    const { humanApprovalsNeeded } = await workflowFor(meta.projectId, tx);
    return getHumanApprovalSummary(tx, input.target, humanApprovalsNeeded);
  });
}
