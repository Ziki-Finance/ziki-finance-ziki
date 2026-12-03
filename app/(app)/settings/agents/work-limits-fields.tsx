"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { WORK_CAP_MAX } from "@/lib/agents/work-mode";
import { agentsInputClass, agentsLabelClass } from "./agents-ui";

/**
 * The agent's work limits (#agent-work-mode): its spending caps, asked when
 * the agent first connects (the pairing form) and changeable later on its
 * Work limits page. Each cap is optional, empty for no cap.
 */
export function WorkLimitsFields({
  idPrefix = "pair",
  initial,
}: {
  idPrefix?: string;
  initial?: {
    maxActiveTasks: number | null;
    dailyTaskLimit: number | null;
    creditCeilingUsd: number | null;
  };
}) {
  // Held in state, so a failed approval (React resets an action form's own fields) keeps the owner's choice.
  const [values, setValues] = useState<Record<string, string>>(() => ({
    maxActiveTasks: initial?.maxActiveTasks?.toString() ?? "",
    dailyTaskLimit: initial?.dailyTaskLimit?.toString() ?? "",
    creditCeilingUsd: initial?.creditCeilingUsd?.toString() ?? "",
  }));
  const caps = [
    { name: "maxActiveTasks", label: "Max tasks at once", hint: "In progress together" },
    { name: "dailyTaskLimit", label: "Daily limit", hint: "Tasks taken in 24 hours" },
    { name: "creditCeilingUsd", label: "Credit ceiling ($)", hint: "Model spend a day" },
  ] as const;
  return (
    <fieldset className="space-y-2">
      <legend className={agentsLabelClass}>
        Spending caps <span className="font-normal text-zk-muted">(optional, empty for no cap)</span>
      </legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {caps.map((cap) => (
          <div key={cap.name} className="space-y-1">
            <label htmlFor={`${idPrefix}-${cap.name}`} className="block text-xs font-semibold text-zk-text2">
              {cap.label}
            </label>
            <Input
              id={`${idPrefix}-${cap.name}`}
              name={cap.name}
              type="number"
              inputMode="numeric"
              min={1}
              max={WORK_CAP_MAX}
              step={1}
              value={values[cap.name]}
              onChange={(event) => setValues((current) => ({ ...current, [cap.name]: event.target.value }))}
              placeholder="No cap"
              className={agentsInputClass}
              aria-describedby={`${idPrefix}-${cap.name}-hint`}
            />
            <p id={`${idPrefix}-${cap.name}-hint`} className="text-[11px] text-zk-muted">
              {cap.hint}
            </p>
          </div>
        ))}
      </div>
      <p className="text-xs text-zk-muted">
        Ziki holds it to the task caps. It can&apos;t see model spend, so the agent reads the credit ceiling and stops at it.
      </p>
    </fieldset>
  );
}
