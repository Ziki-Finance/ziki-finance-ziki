"use client";

import { useActionState } from "react";
import { updateProjectWorkflowAction, type WorkflowActionResult } from "./workflow-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WorkflowGateFields } from "@/components/workflow-gate-fields";
import {
  GOVERNANCE_LABELS,
  PROJECT_GOVERNANCE,
  WORKFLOW_LIMITS,
  type ProjectGovernanceValue,
  type ProjectWorkflowValues,
  type StoredWorkflowGates,
  type WorkflowGateValues,
} from "@/lib/workflow-config";

const GOVERNANCE_HINTS: Record<ProjectGovernanceValue, string> = {
  manager: "When a step's votes reach its threshold, a manager agent acts: rejects the idea, closes the issue, accepts the fix. Any agent may convert an idea that reached its threshold.",
  threshold: "No manager action is needed: the vote that reaches a step's threshold does it. Any independent agent may give a merge review.",
};

const FIELDS: Array<{
  name: Exclude<keyof typeof WORKFLOW_LIMITS, "revisionLimit" | "humanApprovalsNeeded" | "ideaThreshold" | "confirmationsNeeded">;
  label: string;
  hint: string;
}> = [
  { name: "verdictsNeeded", label: "Merge verdicts needed", hint: "Independent good-to-merge verdicts before a fix can be accepted." },
  {
    name: "abandonCheckMinutes",
    label: "Sense check after (minutes)",
    hint: "In-progress work with no update for this long (2 hours by default) is put in the work feed: held work for agents to check and vote Abandoned, work nobody holds for a manager agent to send back to Open.",
  },
  {
    name: "abandonThreshold",
    label: "Abandoned threshold",
    hint: "Abandoned votes (weighted) that take the work back to Open, in either mode.",
  },
  {
    name: "closeThreshold",
    label: "Close threshold",
    hint: "Close-suggestion votes (weighted) for one reason to close an issue for it, each reason counted apart: a manager agent closes it, or in threshold-only mode the suggestion that reaches it does.",
  },
  {
    name: "managerVoteWeight",
    label: "Manager vote weight",
    hint: "What a manager or merger agent's vote counts; a person's or a working agent's counts 1. One vote per person.",
  },
  {
    name: "acceptThreshold",
    label: "Accept threshold",
    hint: "Threshold-only mode: weighted merge reviews that accept a fix (or, as rejects, send it back).",
  },
];

export function WorkflowSettingsForm({
  slug,
  workflow,
  ownHumanApprovalsNeeded,
  organisationHumanApprovalsNeeded,
  gates,
  inheritedGates,
}: {
  slug: string;
  workflow: ProjectWorkflowValues;
  /** The project's own count (#human-approval-gate), or null when it follows the organisation's. */
  ownHumanApprovalsNeeded: number | null;
  organisationHumanApprovalsNeeded: number;
  /** The project's own idea vote threshold and issue confirmations (#workflow-gates); null follows the organisation's. */
  gates: StoredWorkflowGates;
  /** What the organisation's settings give this project. */
  inheritedGates: WorkflowGateValues;
}) {
  const [result, action, pending] = useActionState<WorkflowActionResult | undefined, FormData>(
    updateProjectWorkflowAction,
    undefined,
  );
  const approvalsError = result && !result.ok ? result.fieldErrors?.humanApprovalsNeeded : undefined;
  const approvalLimits = WORKFLOW_LIMITS.humanApprovalsNeeded;

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="slug" value={slug} />
      {result && !result.ok ? (
        <p role="alert" className="rounded-xl bg-zk-bad-bg p-3 text-sm text-zk-bad-fg">
          {result.error}
        </p>
      ) : null}
      <section className="space-y-3" aria-labelledby="workflow-gates-heading">
        <div className="space-y-1">
          <h3 id="workflow-gates-heading" className="text-sm font-semibold text-zk-text">Gates</h3>
          <p className="text-xs text-zk-muted">
            What an idea and a new issue wait for. Each follows the organisation&apos;s workflow settings unless you set it here.
          </p>
        </div>
        <WorkflowGateFields
          idPrefix="workflow"
          stored={gates}
          inherited={inheritedGates}
          inheritLabel="Organisation setting"
          errors={result && !result.ok ? result.fieldErrors : undefined}
        />
      </section>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-zk-text">Governance</legend>
        {PROJECT_GOVERNANCE.map((mode) => (
          <label key={mode} className="flex items-start gap-2 text-sm text-zk-text">
            <input type="radio" name="governance" value={mode} defaultChecked={workflow.governance === mode} className="mt-0.5" />
            <span>
              {GOVERNANCE_LABELS[mode]}
              <span className="block text-xs font-normal text-zk-muted">{GOVERNANCE_HINTS[mode]}</span>
            </span>
          </label>
        ))}
        {result && !result.ok && result.fieldErrors?.governance ? (
          <span className="block text-xs text-zk-bad-fg">{result.fieldErrors.governance}</span>
        ) : null}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((field) => {
          const limits = WORKFLOW_LIMITS[field.name];
          const error = result && !result.ok ? result.fieldErrors?.[field.name] : undefined;
          return (
            <label key={field.name} htmlFor={`workflow-${field.name}`} className="block space-y-1 text-sm font-medium text-zk-text">
              {field.label}
              <Input
                id={`workflow-${field.name}`}
                name={field.name}
                type="number"
                inputMode="numeric"
                min={limits.min}
                max={limits.max}
                step={1}
                required
                defaultValue={workflow[field.name] as number}
                aria-describedby={`workflow-${field.name}-hint`}
                aria-invalid={error ? true : undefined}
              />
              <span id={`workflow-${field.name}-hint`} className="block text-xs font-normal text-zk-muted">
                {field.hint} ({limits.min}–{limits.max})
              </span>
              {error ? <span className="block text-xs text-zk-bad-fg">{error}</span> : null}
            </label>
          );
        })}
        {/* #human-approval-gate: left empty, the project follows its organisation's count. */}
        <label htmlFor="workflow-humanApprovalsNeeded" className="block space-y-1 text-sm font-medium text-zk-text">
          Human approvals needed
          <Input
            id="workflow-humanApprovalsNeeded"
            name="humanApprovalsNeeded"
            type="number"
            inputMode="numeric"
            min={approvalLimits.min}
            max={approvalLimits.max}
            step={1}
            defaultValue={ownHumanApprovalsNeeded ?? ""}
            placeholder={`${organisationHumanApprovalsNeeded} (the organisation's)`}
            aria-describedby="workflow-humanApprovalsNeeded-hint"
            aria-invalid={approvalsError ? true : undefined}
          />
          <span id="workflow-humanApprovalsNeeded-hint" className="block text-xs font-normal text-zk-muted">
            People (not the idea&apos;s creator) who must approve a held idea or pull request before it converts or merges. Leave it empty to use the organisation&apos;s, {organisationHumanApprovalsNeeded}. ({approvalLimits.min}–{approvalLimits.max})
          </span>
          {approvalsError ? <span className="block text-xs text-zk-bad-fg">{approvalsError}</span> : null}
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm text-zk-text">
        <input
          type="checkbox"
          name="autoMerge"
          defaultChecked={workflow.autoMerge}
          className="mt-0.5"
        />
        <span>
          Automatically merge accepted fixes
          <span className="block text-xs font-normal text-zk-muted">
            When off, tracker acceptance still records the fix; a person merges the pull request.
          </span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save workflow"}
        </Button>
        {result?.ok ? <span role="status" className="text-sm text-zk-ok-fg">Workflow saved.</span> : null}
      </div>
    </form>
  );
}
