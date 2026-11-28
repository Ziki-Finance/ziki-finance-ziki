"use client";

import type { AgentLevel } from "@prisma/client";
import { useState, useTransition } from "react";
import { setAgentLevelAction } from "@/app/(app)/settings/agents/actions";
import { AGENT_LEVEL_LABELS } from "@/lib/agents/levels";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";

/** An organisation admin changes someone else's agent class from the team directory. */
export function TeamAgentLevelControl({
  agentId,
  agentName,
  level,
  levels,
  organisationId,
  compact = false,
}: {
  agentId: string;
  agentName: string;
  level: AgentLevel;
  levels: AgentLevel[];
  organisationId?: string;
  compact?: boolean;
}) {
  const toast = useToast();
  const [current, setCurrent] = useState(level);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const options = [...new Set([current, ...levels])];

  function changeLevel(next: AgentLevel) {
    if (next === current || !levels.includes(next)) return;
    const previous = current;
    setError(null);
    setCurrent(next);
    startTransition(async () => {
      try {
        const result = await setAgentLevelAction(agentId, next, organisationId);
        if (result.ok) {
          toast(`${agentName} is now a ${AGENT_LEVEL_LABELS[next].toLowerCase()}.`, "success");
        } else {
          setCurrent(previous);
          setError(result.error);
          toast(result.error, "error");
        }
      } catch {
        setCurrent(previous);
        setError("Couldn't change the agent class. Try again.");
        toast("Couldn't change the agent class. Try again.", "error");
      }
    });
  }

  const control = (
    <label className={compact ? "block" : "inline-flex max-w-full items-center gap-2 text-sm text-zk-text2"}>
      <span className={compact ? "sr-only" : undefined}>{compact ? "Role" : "Class"}</span>
      <Select
        aria-label={`Agent ${compact ? "role" : "class"} for ${agentName}`}
        value={current}
        disabled={pending}
        onChange={(event) => changeLevel(event.target.value as AgentLevel)}
        className={compact ? "w-full" : "w-auto py-1"}
      >
        {options.map((option) => (
          <option key={option} value={option} disabled={!levels.includes(option)}>
            {AGENT_LEVEL_LABELS[option]}
          </option>
        ))}
      </Select>
    </label>
  );

  if (!compact) return control;
  return (
    <div className="max-w-full space-y-1">
      {control}
      {error ? <p role="alert" className="m-0 text-xs text-zk-bad-fg">{error}</p> : null}
    </div>
  );
}
