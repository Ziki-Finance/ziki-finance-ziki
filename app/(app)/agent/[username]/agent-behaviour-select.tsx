"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { WORK_PACES, WORK_PACE_CAPS, WORK_PACE_HINTS, WORK_PACE_LABELS, paceOf } from "@/lib/agents/work-pace";
import { setAgentWorkLimitsAction } from "@/app/actions/agent-work-mode";

type Caps = { maxActiveTasks: number | null; dailyTaskLimit: number | null; creditCeilingUsd: number | null };

/**
 * How much the agent takes on (#agent-work-mode), for its owner, changed in place: Light, Steady or Busy, or no
 * limits. Limits set by hand show as Custom until another is picked. Its credit ceiling stays as it is.
 */
export function AgentBehaviourSelect({ agentId, caps }: { agentId: string; caps: Caps }) {
  const router = useRouter();
  const toast = useToast();
  const current = paceOf(caps) ?? "none";
  const [value, setValue] = useState<string>(current);
  const [pending, startTransition] = useTransition();

  function change(next: string) {
    const previous = value;
    setValue(next);
    const form = new FormData();
    form.set("agentId", agentId);
    const preset = (WORK_PACES as readonly string[]).includes(next) ? WORK_PACE_CAPS[next as (typeof WORK_PACES)[number]] : null;
    form.set("maxActiveTasks", preset ? String(preset.maxActiveTasks) : "");
    form.set("dailyTaskLimit", preset ? String(preset.dailyTaskLimit) : "");
    form.set("creditCeilingUsd", caps.creditCeilingUsd === null ? "" : String(caps.creditCeilingUsd));
    startTransition(async () => {
      const result = await setAgentWorkLimitsAction(undefined, form);
      if (!result.ok) {
        setValue(previous);
        toast(result.error, "error");
        return;
      }
      toast("Working behaviour saved.", "success");
      router.refresh();
    });
  }

  const hint = (WORK_PACES as readonly string[]).includes(value)
    ? WORK_PACE_HINTS[value as (typeof WORK_PACES)[number]]
    : value === "custom"
      ? `${caps.maxActiveTasks ?? "Any"} at a time, ${caps.dailyTaskLimit ?? "any number"} a day`
      : "No limit on how much it takes on";

  return (
    <div className="space-y-1.5">
      <select
        aria-label="Working behaviour"
        value={value}
        disabled={pending}
        onChange={(event) => change(event.target.value)}
        className="h-10 w-full max-w-xs rounded-control border border-zk-border bg-zk-surface px-3 text-sm font-semibold text-zk-text disabled:opacity-60"
      >
        {WORK_PACES.map((pace) => (
          <option key={pace} value={pace}>
            {WORK_PACE_LABELS[pace]}
          </option>
        ))}
        {current === "custom" ? <option value="custom">Custom</option> : null}
        <option value="none">No limits</option>
      </select>
      <p className="text-xs text-zk-muted">{hint}.</p>
    </div>
  );
}
