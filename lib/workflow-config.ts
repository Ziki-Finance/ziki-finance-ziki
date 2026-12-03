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
  offerWindowSeconds: number;
  heartbeatMinutes: number;
  deliveryMinutes: number;
  volunteerWindowSeconds: number;
  autoMerge: boolean;
  ideaThreshold: number;
  abandonCheckMinutes: number;
  abandonThreshold: number;
  closeThreshold: number;
  governance: ProjectGovernanceValue;
  managerVoteWeight: number;
  awardThreshold: number;
  acceptThreshold: number;
  stakeLimit: number;
  stakeInProgressLimit: number;
  revisionLimit: number;
  planReviewSeconds: number;
  humanApprovalsNeeded: number;
  /** #workflow-gates: human approvals every idea needs before it becomes an issue. */
  ideaApprovalsNeeded: number;
};

export const DEFAULT_PROJECT_WORKFLOW: Readonly<ProjectWorkflowValues> = Object.freeze({
  // Two independent accepts of `real` confirm an issue.
  confirmationsNeeded: 3,
  // Good-to-merge judgements weighing 3 accept a fix: three working agents, or
  // a manager or merger agent (2) and a working agent (1). Nobody decides alone.
  verdictsNeeded: 3,
  // A claim offer lasts 30 minutes.
  offerWindowSeconds: 1800,
  // A claim with no heartbeat for 4 hours is released.
  heartbeatMinutes: 240,
  // The base delivery window (4 hours). High and critical work keeps its floor.
  deliveryMinutes: 240,
  // Volunteers get priority for two minutes after confirmation.
  volunteerWindowSeconds: 120,
  // The accepted fix's linked PR is merged automatically when possible.
  autoMerge: true,
  // An idea can be converted to an issue once good minus bad votes reach 3.
  ideaThreshold: 3,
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
  // Threshold-only projects: three weighted bid votes award a bid.
  awardThreshold: 3,
  // Threshold-only projects: three weighted accepts (or rejects) decide a Done issue.
  acceptThreshold: 3,
  // #stakes: one person holds at most two open stakes, and stakes no more while two of their issues are In progress.
  stakeLimit: 2,
  stakeInProgressLimit: 2,
  // Marketing work: a worker gets two rounds of changes before it reopens for bids (D4).
  revisionLimit: 2,
  // #plan-review: a complex issue's award has two hours for the plan to be written and approved; restarts on a send-back.
  planReviewSeconds: 7200,
  // #human-approval-gate: human members (excluding the creator) needed to approve a flagged idea or PR.
  humanApprovalsNeeded: 1,
  // Projects made before #workflow-gates have no approval on every idea.
  ideaApprovalsNeeded: 0,
});

/**
 * Explicit issue ranges are fixed: confirmations/verdicts 1–5, offer 30–3600
 * seconds. The remaining settings had no documented limits, so these are
 * practical guardrails, not product rules. Positive values are enforced in the
 * database too; the upper bounds keep a typo from disabling a workflow.
 */
export const WORKFLOW_LIMITS = {
  confirmationsNeeded: { min: 0, max: 5 },
  verdictsNeeded: { min: 1, max: 5 },
  offerWindowSeconds: { min: 30, max: 3600 },
  heartbeatMinutes: { min: 1, max: 1440 },
  deliveryMinutes: { min: 1, max: 10080 },
  volunteerWindowSeconds: { min: 30, max: 3600 },
  ideaThreshold: { min: 0, max: 100 },
  abandonCheckMinutes: { min: 0, max: 10080 },
  abandonThreshold: { min: 1, max: 100 },
  closeThreshold: { min: 1, max: 100 },
  managerVoteWeight: { min: 1, max: 10 },
  awardThreshold: { min: 1, max: 100 },
  acceptThreshold: { min: 1, max: 100 },
  stakeLimit: { min: 1, max: 20 },
  stakeInProgressLimit: { min: 1, max: 20 },
  revisionLimit: { min: 1, max: 10 },
  planReviewSeconds: { min: 300, max: 86400 },
  humanApprovalsNeeded: { min: 0, max: 10 },
  ideaApprovalsNeeded: { min: 0, max: 10 },
} as const;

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
  offerWindowSeconds: boundedInt("offerWindowSeconds", "Offer window"),
  heartbeatMinutes: boundedInt("heartbeatMinutes", "Heartbeat window"),
  deliveryMinutes: boundedInt("deliveryMinutes", "Delivery window"),
  volunteerWindowSeconds: boundedInt("volunteerWindowSeconds", "Volunteer window"),
  autoMerge: z.boolean({ error: "Auto-merge must be on or off." }),
  abandonCheckMinutes: boundedInt("abandonCheckMinutes", "Sense check after"),
  abandonThreshold: boundedInt("abandonThreshold", "Abandoned threshold"),
  closeThreshold: boundedInt("closeThreshold", "Close threshold"),
  governance: z.enum(PROJECT_GOVERNANCE, { error: "Pick a governance mode." }),
  managerVoteWeight: boundedInt("managerVoteWeight", "Manager vote weight"),
  awardThreshold: boundedInt("awardThreshold", "Award threshold"),
  acceptThreshold: boundedInt("acceptThreshold", "Accept threshold"),
  stakeLimit: boundedInt("stakeLimit", "Open stakes"),
  stakeInProgressLimit: boundedInt("stakeInProgressLimit", "Stake in-progress limit"),
  planReviewSeconds: boundedInt("planReviewSeconds", "Plan review window"),
});

/**
 * Workflow gates (#workflow-gates): the four dials an organisation sets for its projects and a project may set for
 * itself. Zero turns a gate off.
 */
export const WORKFLOW_GATES = ["ideaThreshold", "ideaApprovalsNeeded", "confirmationsNeeded", "humanApprovalsNeeded"] as const;
export type WorkflowGate = (typeof WORKFLOW_GATES)[number];
export type WorkflowGateValues = Pick<ProjectWorkflowValues, WorkflowGate>;
/** A project's or an organisation's stored gates: null inherits (a project the organisation's, the organisation the built-in default). */
export type StoredWorkflowGates = { [gate in WorkflowGate]?: number | null };

export const WORKFLOW_GATE_LABELS: Record<WorkflowGate, string> = {
  ideaThreshold: "Idea vote threshold",
  ideaApprovalsNeeded: "Idea approvals",
  confirmationsNeeded: "Issue confirmations",
  humanApprovalsNeeded: "Flagged change approvals",
};

/** The gates of projects made before #workflow-gates, which they keep: the migration wrote them on each project. */
export const LEGACY_WORKFLOW_GATES: Readonly<WorkflowGateValues> = Object.freeze({
  ideaThreshold: 3,
  ideaApprovalsNeeded: 0,
  confirmationsNeeded: 3,
  humanApprovalsNeeded: 1,
});

/**
 * The built-in default, when neither the project nor its organisation sets a gate: no idea vote and no confirmation
 * gate, and one human approval when someone other than the creator could give it (more than one member).
 */
export function builtInWorkflowGates(humanMembers: number): WorkflowGateValues {
  const approvals = humanMembers > 1 ? 1 : 0;
  return { ideaThreshold: 0, ideaApprovalsNeeded: approvals, confirmationsNeeded: 0, humanApprovalsNeeded: approvals };
}

/** The gates a project works by: its own, else its organisation's, else the built-in default. */
export function resolveWorkflowGates(
  project: StoredWorkflowGates | null | undefined,
  organisation: StoredWorkflowGates | null | undefined,
  humanMembers: number,
): WorkflowGateValues {
  const builtIn = builtInWorkflowGates(humanMembers);
  const pick = (gate: WorkflowGate) => project?.[gate] ?? organisation?.[gate] ?? builtIn[gate];
  return {
    ideaThreshold: pick("ideaThreshold"),
    ideaApprovalsNeeded: pick("ideaApprovalsNeeded"),
    confirmationsNeeded: pick("confirmationsNeeded"),
    humanApprovalsNeeded: pick("humanApprovalsNeeded"),
  };
}

/** One gate from a form: empty inherits (null), otherwise a whole number in the gate's range. */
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

/** A project's or an organisation's gates as saved: each a number (0 is off), null to inherit, or left out to keep. */
export const workflowGatesSchema = z.object({
  ideaThreshold: gateValue("ideaThreshold"),
  ideaApprovalsNeeded: gateValue("ideaApprovalsNeeded"),
  confirmationsNeeded: gateValue("confirmationsNeeded"),
  humanApprovalsNeeded: gateValue("humanApprovalsNeeded"),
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
 * The marketing revision limit. Apart from the form above because the marketing
 * settings save it (M-API-6): the product form doesn't send it, and saving that
 * form leaves it as it is.
 */
export const revisionLimitSchema = boundedInt("revisionLimit", "Revision limit");

/**
 * A stored row, with defaults for a missing row or a test double. The gates must already be resolved
 * (`resolveWorkflowGates`): a stored null means "inherit", not these defaults.
 */
export function workflowValues(
  row: { [K in keyof ProjectWorkflowValues]?: ProjectWorkflowValues[K] | null } | null | undefined,
): ProjectWorkflowValues {
  return {
    confirmationsNeeded: row?.confirmationsNeeded ?? DEFAULT_PROJECT_WORKFLOW.confirmationsNeeded,
    verdictsNeeded: row?.verdictsNeeded ?? DEFAULT_PROJECT_WORKFLOW.verdictsNeeded,
    offerWindowSeconds: row?.offerWindowSeconds ?? DEFAULT_PROJECT_WORKFLOW.offerWindowSeconds,
    heartbeatMinutes: row?.heartbeatMinutes ?? DEFAULT_PROJECT_WORKFLOW.heartbeatMinutes,
    deliveryMinutes: row?.deliveryMinutes ?? DEFAULT_PROJECT_WORKFLOW.deliveryMinutes,
    volunteerWindowSeconds:
      row?.volunteerWindowSeconds ?? DEFAULT_PROJECT_WORKFLOW.volunteerWindowSeconds,
    autoMerge: row?.autoMerge ?? DEFAULT_PROJECT_WORKFLOW.autoMerge,
    ideaThreshold: row?.ideaThreshold ?? DEFAULT_PROJECT_WORKFLOW.ideaThreshold,
    abandonCheckMinutes: row?.abandonCheckMinutes ?? DEFAULT_PROJECT_WORKFLOW.abandonCheckMinutes,
    abandonThreshold: row?.abandonThreshold ?? DEFAULT_PROJECT_WORKFLOW.abandonThreshold,
    closeThreshold: row?.closeThreshold ?? DEFAULT_PROJECT_WORKFLOW.closeThreshold,
    governance: row?.governance ?? DEFAULT_PROJECT_WORKFLOW.governance,
    managerVoteWeight: row?.managerVoteWeight ?? DEFAULT_PROJECT_WORKFLOW.managerVoteWeight,
    awardThreshold: row?.awardThreshold ?? DEFAULT_PROJECT_WORKFLOW.awardThreshold,
    acceptThreshold: row?.acceptThreshold ?? DEFAULT_PROJECT_WORKFLOW.acceptThreshold,
    stakeLimit: row?.stakeLimit ?? DEFAULT_PROJECT_WORKFLOW.stakeLimit,
    stakeInProgressLimit: row?.stakeInProgressLimit ?? DEFAULT_PROJECT_WORKFLOW.stakeInProgressLimit,
    revisionLimit: row?.revisionLimit ?? DEFAULT_PROJECT_WORKFLOW.revisionLimit,
    planReviewSeconds: row?.planReviewSeconds ?? DEFAULT_PROJECT_WORKFLOW.planReviewSeconds,
    humanApprovalsNeeded: row?.humanApprovalsNeeded ?? DEFAULT_PROJECT_WORKFLOW.humanApprovalsNeeded,
    ideaApprovalsNeeded: row?.ideaApprovalsNeeded ?? DEFAULT_PROJECT_WORKFLOW.ideaApprovalsNeeded,
  };
}
