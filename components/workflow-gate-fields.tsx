"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import {
  WORKFLOW_GATES,
  WORKFLOW_GATE_LABELS,
  WORKFLOW_LIMITS,
  type StoredWorkflowGates,
  type WorkflowGate,
  type WorkflowGateValues,
} from "@/lib/workflow-config";

const GATE_HINTS: Record<WorkflowGate, string> = {
  ideaThreshold:
    "Net good votes (good minus bad) an idea needs before it can become an issue. Off: an idea becomes an issue as soon as its human approvals are in.",
  ideaApprovalsNeeded:
    "Members, other than the person who filed it, who must approve every idea before it becomes an issue.",
  confirmationsNeeded: "Weighted confirms that confirm a new issue before work starts. Off: new issues start Open.",
  humanApprovalsNeeded:
    "Members, other than the creator, who must approve an idea or pull request flagged under the human approval guidelines.",
};

type Mode = "inherit" | "off" | "on";

function modeOf(value: number | null | undefined): Mode {
  if (value === null || value === undefined) return "inherit";
  return value === 0 ? "off" : "on";
}

function describe(value: number): string {
  return value === 0 ? "off" : String(value);
}

/**
 * The four workflow gates (#workflow-gates) as a form's fields: each inherits (`inheritLabel`, showing the value it
 * inherits), is off, or takes a number. Read back with `gateFromForm` (lib/workflow-config.ts).
 */
export function WorkflowGateFields({
  idPrefix,
  stored,
  inherited,
  inheritLabel,
  inheritHints,
  errors,
}: {
  idPrefix: string;
  stored: StoredWorkflowGates;
  /** What each gate is when it inherits. */
  inherited: WorkflowGateValues;
  /** "Organisation setting" for a project, "Default" for an organisation. */
  inheritLabel: string;
  /** Optional words on where an inherited value comes from, per gate. */
  inheritHints?: Partial<Record<WorkflowGate, string>>;
  errors?: Record<string, string>;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {WORKFLOW_GATES.map((gate) => (
        <GateField
          key={gate}
          idPrefix={idPrefix}
          gate={gate}
          stored={stored[gate]}
          inherited={inherited[gate]}
          inheritLabel={inheritLabel}
          inheritHint={inheritHints?.[gate]}
          error={errors?.[gate]}
        />
      ))}
    </div>
  );
}

function GateField({
  idPrefix,
  gate,
  stored,
  inherited,
  inheritLabel,
  inheritHint,
  error,
}: {
  idPrefix: string;
  gate: WorkflowGate;
  stored: number | null | undefined;
  inherited: number;
  inheritLabel: string;
  inheritHint?: string;
  error?: string;
}) {
  const [mode, setMode] = useState<Mode>(modeOf(stored));
  const limits = WORKFLOW_LIMITS[gate];
  const id = `${idPrefix}-${gate}`;
  const options: Array<{ value: Mode; label: string }> = [
    { value: "inherit", label: `${inheritLabel} (${describe(inherited)})` },
    { value: "off", label: "Off" },
    { value: "on", label: "Require" },
  ];
  return (
    <fieldset className="space-y-1.5" aria-describedby={`${id}-hint`}>
      <legend className="text-sm font-medium text-zk-text">{WORKFLOW_GATE_LABELS[gate]}</legend>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {options.map((option) => (
          <label key={option.value} className="flex items-center gap-1.5 text-sm text-zk-text">
            <input
              type="radio"
              name={`${gate}Mode`}
              value={option.value}
              checked={mode === option.value}
              onChange={() => setMode(option.value)}
            />
            {option.label}
          </label>
        ))}
        <label htmlFor={id} className="sr-only">
          {WORKFLOW_GATE_LABELS[gate]}: how many
        </label>
        <Input
          id={id}
          name={gate}
          type="number"
          inputMode="numeric"
          min={Math.max(limits.min, 1)}
          max={limits.max}
          step={1}
          className="w-20"
          disabled={mode !== "on"}
          required={mode === "on"}
          defaultValue={stored && stored > 0 ? stored : Math.max(inherited, 1)}
          aria-invalid={error ? true : undefined}
        />
      </div>
      <span id={`${id}-hint`} className="block text-xs font-normal text-zk-muted">
        {GATE_HINTS[gate]}
        {inheritHint ? ` ${inheritHint}` : ""}
      </span>
      {error ? <span className="block text-xs text-zk-bad-fg">{error}</span> : null}
    </fieldset>
  );
}
