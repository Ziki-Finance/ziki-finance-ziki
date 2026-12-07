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
  confirmationsNeeded: number;
  verdictsNeeded: number;
  autoMerge: boolean;
  abandonCheckMinutes: number;
  abandonThreshold: number;
  closeThreshold: number;
  governance: ProjectGovernanceValue;
  managerVoteWeight: number;
  acceptThreshold: number;
  revisionLimit: number;
  humanApprovalsNeeded: number;
};

export const DEFAULT_PROJECT_WORKFLOW: Readonly<ProjectWorkflowValues> = Object.freeze({
  // Two independent accepts of `real` confirm an issue.
  confirmationsNeeded: 3,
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
 * Explicit issue ranges are fixed: confirmations/verdicts 1–5. The remaining settings had no documented limits, so these are
 * practical guardrails, not product rules. Positive values are enforced in the
 * database too; the upper bounds keep a typo from disabling a workflow.
 */
export const WORKFLOW_LIMITS = {
  // 0 turns the gate off (#workflow-gates).
  confirmationsNeeded: { min: 0, max: 5 },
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
export type StoredWorkflow = Omit<Partial<ProjectWorkflowValues>, "humanApprovalsNeeded" | "confirmationsNeeded"> & {
  humanApprovalsNeeded?: number | null;
  /** Null follows the organisation's (#workflow-gates). */
  confirmationsNeeded?: number | null;
};

/**
 * Workflow gates (#workflow-gates): what a new issue waits for. An organisation sets them for its projects and a
 * project may set its own. Zero turns a gate off. Today there is one, the confirmations an issue needs; the human
 * approvals count is separate (#human-approval-gate), as is idea review (#jev-review).
 */
export const WORKFLOW_GATES = ["confirmationsNeeded"] as const;
export type WorkflowGate = (typeof WORKFLOW_GATES)[number];
export type WorkflowGateValues = Pick<ProjectWorkflowValues, WorkflowGate>;
/** A project's or an organisation's stored gates: null inherits (a project the organisation's, the organisation the built-in default). */
export type StoredWorkflowGates = { [gate in WorkflowGate]?: number | null };

export const WORKFLOW_GATE_LABELS: Record<WorkflowGate, string> = {
  confirmationsNeeded: "Issue confirmations",
};

/** The gates of projects made before #workflow-gates, which they keep: the migration left them on each project. */
export const LEGACY_WORKFLOW_GATES: Readonly<WorkflowGateValues> = Object.freeze({ confirmationsNeeded: 3 });

/** The built-in default, when neither the project nor its organisation sets a gate: no confirmation gate. */
export const BUILT_IN_WORKFLOW_GATES: Readonly<WorkflowGateValues> = Object.freeze({ confirmationsNeeded: 0 });

/** The gates a project works by: its own, else its organisation's, else the built-in default. */
export function resolveWorkflowGates(
  project: StoredWorkflowGates | null | undefined,
  organisation: StoredWorkflowGates | null | undefined,
): WorkflowGateValues {
  return {
    confirmationsNeeded: project?.confirmationsNeeded ?? organisation?.confirmationsNeeded ?? BUILT_IN_WORKFLOW_GATES.confirmationsNeeded,
  };
}

/** One gate from a form: a number (0 is off), null to inherit, or left out to keep. */
const gateValue = (gate: WorkflowGate) => {
  const { min, max } = WORKFLOW_LIMITS[gate];
  const label = WORKFLOW_GATE_LABELS[gate];
  return z
    .number({ error: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(min, `${label} must be at least ${min}.`)
    .max(max, `${label} must be at most ${max}.`)
    .nullable()
    .optional();
};

/** A project's or an organisation's gates as saved. */
export const workflowGatesSchema = z.object({
  confirmationsNeeded: gateValue("confirmationsNeeded"),
});
export type WorkflowGatesInput = z.infer<typeof workflowGatesSchema>;

/**
 * Reads one gate from a form (components/workflow-gate-fields.tsx): mode "inherit" is null, "off" is 0, "on" takes the
 * number field. With no mode a number alone is that number, and a form with neither leaves the gate as it is
 * (undefined). A number that isn't one comes back as NaN for the schema to refuse.
 */
export function gateFromForm(formData: FormData, gate: WorkflowGate): number | null | undefined {
  const mode = formData.get(`${gate}Mode`);
  const raw = formData.get(gate);
  const number = () => {
    const text = String(raw ?? "").trim();
    return text === "" ? Number.NaN : Number(text);
  };
  if (mode === null) return raw === null ? undefined : number();
  if (mode === "off") return 0;
  if (mode === "on") return number();
  return null;
}

/**
 * A stored row, with defaults for a missing row or a test double. `organisationHumanApprovalsNeeded` is the
 * organisation's count (#human-approval-gate), used when the project sets none.
 */
export function workflowValues(
  row: StoredWorkflow | null | undefined,
  organisationHumanApprovalsNeeded?: number | null,
): ProjectWorkflowValues {
  return {
    confirmationsNeeded: row?.confirmationsNeeded ?? DEFAULT_PROJECT_WORKFLOW.confirmationsNeeded,
    verdictsNeeded: row?.verdictsNeeded ?? DEFAULT_PROJECT_WORKFLOW.verdictsNeeded,
    autoMerge: row?.autoMerge ?? DEFAULT_PROJECT_WORKFLOW.autoMerge,
    abandonCheckMinutes: row?.abandonCheckMinutes ?? DEFAULT_PROJECT_WORKFLOW.abandonCheckMinutes,
    abandonThreshold: row?.abandonThreshold ?? DEFAULT_PROJECT_WORKFLOW.abandonThreshold,
    closeThreshold: row?.closeThreshold ?? DEFAULT_PROJECT_WORKFLOW.closeThreshold,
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
