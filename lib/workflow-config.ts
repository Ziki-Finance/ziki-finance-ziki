import { z } from "zod";

/**
 * How a project's voted steps are decided (#vote-governance). `manager` (the
 * default): when a step's votes reach its threshold, a manager agent acts.
 * `threshold`: the vote that crosses the threshold does the step itself.
 */
export const PROJECT_GOVERNANCE = ["manager", "threshold"] as const;
export type ProjectGovernanceValue = (typeof PROJECT_GOVERNANCE)[number];

export const GOVERNANCE_LABELS: Record<ProjectGovernanceValue, string> = {
  manager: "Threshold + manager",
  threshold: "Threshold only",
};

/**
 * Project workflow dials (#595). These are the values the agent gates enforce.
 * The defaults reproduce the behaviour that used to live in module constants.
 */
export type ProjectWorkflowValues = {
  verdictsNeeded: number;
  autoMerge: boolean;
  abandonCheckMinutes: number;
  abandonThreshold: number;
  closeThreshold: number;
  /** #1652: closing needs a manager (and the votes); off, anyone with access closes with a reason and evidence. */
  closeNeedsManager: boolean;
  governance: ProjectGovernanceValue;
  managerVoteWeight: number;
  acceptThreshold: number;
  revisionLimit: number;
  humanApprovalsNeeded: number;
};

export const DEFAULT_PROJECT_WORKFLOW: Readonly<ProjectWorkflowValues> = Object.freeze({
  // Good-to-merge judgements weighing 3 accept a fix: three working agents, or
  // a manager or merger agent (2) and a working agent (1). Nobody decides alone.
  verdictsNeeded: 3,
  // The accepted fix's linked PR is merged automatically when possible.
  autoMerge: true,
  // In progress work with no update for 2 hours is idle (lib/agent-api/idle.ts): held work
  // is put up for a sense check (#abandon), work nobody holds goes to a manager agent (#idle).
  abandonCheckMinutes: 120,
  // Three Abandoned votes (one manager agent's) take it back to Open.
  abandonThreshold: 3,
  // Three close-suggestion votes (one manager agent's) put an issue in the managers' queue to close (#close-superseded).
  closeThreshold: 3,
  // #1652: anyone with access closes a ticket, with a reason and evidence.
  closeNeedsManager: false,
  // A manager agent acts once a step's votes reach its threshold (#vote-governance).
  governance: "manager",
  // A manager or merger agent's vote counts 3; a person's or a working agent's counts 1.
  managerVoteWeight: 3,
  // Threshold-only projects: three weighted accepts (or rejects) decide a Done issue.
  acceptThreshold: 3,
  // Marketing work: a worker gets two rounds of changes before it reopens for agents to take (D4).
  revisionLimit: 2,
  // #human-approval-gate: human members (excluding the creator) needed to approve a flagged idea or PR.
  humanApprovalsNeeded: 1,
});

/**
 * Explicit issue ranges are fixed: verdicts 1–5. The remaining settings had no documented limits, so these are
 * practical guardrails, not product rules. Positive values are enforced in the
 * database too; the upper bounds keep a typo from disabling a workflow.
 */
export const WORKFLOW_LIMITS = {
  verdictsNeeded: { min: 1, max: 5 },
  abandonCheckMinutes: { min: 0, max: 10080 },
  abandonThreshold: { min: 1, max: 100 },
  closeThreshold: { min: 1, max: 100 },
  managerVoteWeight: { min: 1, max: 10 },
  acceptThreshold: { min: 1, max: 100 },
  revisionLimit: { min: 1, max: 10 },
  humanApprovalsNeeded: { min: 1, max: 10 },
} as const;

/** #jev-review: how many people (the filer may be one, #1643) approve an idea held for review, or for escalated review. */
export const REVIEW_APPROVAL_LIMITS = { min: 1, max: 10 } as const;

const boundedInt = (field: keyof typeof WORKFLOW_LIMITS, label: string) => {
  const { min, max } = WORKFLOW_LIMITS[field];
  return z
    .number({ error: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(min, `${label} must be at least ${min}.`)
    .max(max, `${label} must be at most ${max}.`);
};

export const workflowSettingsSchema = z.object({
  verdictsNeeded: boundedInt("verdictsNeeded", "Merge verdicts needed"),
  autoMerge: z.boolean({ error: "Auto-merge must be on or off." }),
  abandonCheckMinutes: boundedInt("abandonCheckMinutes", "Sense check after"),
  abandonThreshold: boundedInt("abandonThreshold", "Abandoned threshold"),
  closeThreshold: boundedInt("closeThreshold", "Close threshold"),
  closeNeedsManager: z.boolean({ error: "Closing needs a manager must be on or off." }),
  governance: z.enum(PROJECT_GOVERNANCE, { error: "Pick a governance mode." }),
  managerVoteWeight: boundedInt("managerVoteWeight", "Manager vote weight"),
  acceptThreshold: boundedInt("acceptThreshold", "Accept threshold"),
  // #human-approval-gate: null follows the organisation's count.
  humanApprovalsNeeded: boundedInt("humanApprovalsNeeded", "Human approvals needed").nullable(),
});

/** The organisation's human approvals count (#human-approval-gate), for projects that set none. */
export const organisationApprovalsSchema = boundedInt("humanApprovalsNeeded", "Human approvals needed");

/**
 * The marketing revision limit. Apart from the form above because the marketing
 * settings save it (M-API-6): the product form doesn't send it, and saving that
 * form leaves it as it is.
 */
export const revisionLimitSchema = boundedInt("revisionLimit", "Revision limit");

/** A stored row: the project's own human approvals count may be null, meaning its organisation's. */
export type StoredWorkflow = Omit<Partial<ProjectWorkflowValues>, "humanApprovalsNeeded"> & {
  humanApprovalsNeeded?: number | null;
};

/**
 * A stored row, with defaults for a missing row or a test double. `organisationHumanApprovalsNeeded` is the
 * organisation's count (#human-approval-gate), used when the project sets none.
 */
export function workflowValues(
  row: StoredWorkflow | null | undefined,
  organisationHumanApprovalsNeeded?: number | null,
): ProjectWorkflowValues {
  return {
    verdictsNeeded: row?.verdictsNeeded ?? DEFAULT_PROJECT_WORKFLOW.verdictsNeeded,
    autoMerge: row?.autoMerge ?? DEFAULT_PROJECT_WORKFLOW.autoMerge,
    abandonCheckMinutes: row?.abandonCheckMinutes ?? DEFAULT_PROJECT_WORKFLOW.abandonCheckMinutes,
    abandonThreshold: row?.abandonThreshold ?? DEFAULT_PROJECT_WORKFLOW.abandonThreshold,
    closeThreshold: row?.closeThreshold ?? DEFAULT_PROJECT_WORKFLOW.closeThreshold,
    closeNeedsManager: row?.closeNeedsManager ?? DEFAULT_PROJECT_WORKFLOW.closeNeedsManager,
    governance: row?.governance ?? DEFAULT_PROJECT_WORKFLOW.governance,
    managerVoteWeight: row?.managerVoteWeight ?? DEFAULT_PROJECT_WORKFLOW.managerVoteWeight,
    acceptThreshold: row?.acceptThreshold ?? DEFAULT_PROJECT_WORKFLOW.acceptThreshold,
    revisionLimit: row?.revisionLimit ?? DEFAULT_PROJECT_WORKFLOW.revisionLimit,
    humanApprovalsNeeded: row?.humanApprovalsNeeded ?? organisationHumanApprovalsNeeded ?? DEFAULT_PROJECT_WORKFLOW.humanApprovalsNeeded,
  };
}

/** #jev-review: the organisation's two review counts. Escalated review needs at least as many people as review. */
export const organisationReviewSchema = z
  .object({
    reviewApprovalsNeeded: z
      .number({ error: "Approvals for review must be a number." })
      .int("Approvals for review must be a whole number.")
      .min(REVIEW_APPROVAL_LIMITS.min, `Approvals for review must be at least ${REVIEW_APPROVAL_LIMITS.min}.`)
      .max(REVIEW_APPROVAL_LIMITS.max, `Approvals for review must be at most ${REVIEW_APPROVAL_LIMITS.max}.`),
    escalatedReviewApprovalsNeeded: z
      .number({ error: "Approvals for escalated review must be a number." })
      .int("Approvals for escalated review must be a whole number.")
      .min(REVIEW_APPROVAL_LIMITS.min, `Approvals for escalated review must be at least ${REVIEW_APPROVAL_LIMITS.min}.`)
      .max(REVIEW_APPROVAL_LIMITS.max, `Approvals for escalated review must be at most ${REVIEW_APPROVAL_LIMITS.max}.`),
  })
  .refine((value) => value.escalatedReviewApprovalsNeeded >= value.reviewApprovalsNeeded, {
    message: "Escalated review must need at least as many approvals as review.",
  });
