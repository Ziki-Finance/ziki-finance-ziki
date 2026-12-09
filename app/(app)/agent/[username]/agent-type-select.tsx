"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AgentLevel } from "@prisma/client";
import { useToast } from "@/components/ui/toast";
import { AGENT_LEVELS, AGENT_LEVEL_LABELS } from "@/lib/agents/levels";
import { setAgentLevelAction } from "@/app/(app)/settings/agents/actions";

/**
 * The agent's type in the organisation (#user-agents), changed in place: Working, Manager or Merger. Its owner may
 * set Working; only an organisation admin may make it a manager or merger, so those are off for anyone else.
 */
export function AgentTypeSelect({
  agentId,
  organisationId,
  organisationName,
  level,
  canPromote,
}: {
  agentId: string;
  organisationId: string;
  organisationName: string;
  level: AgentLevel;
  canPromote: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState<AgentLevel>(level);
  const [pending, startTransition] = useTransition();

  function change(next: AgentLevel) {
    const previous = value;
    setValue(next);
    startTransition(async () => {
      const result = await setAgentLevelAction(agentId, next, organisationId);
      if (!result.ok) {
        setValue(previous);
        toast(result.error, "error");
        return;
      }
      toast(`Now a ${AGENT_LEVEL_LABELS[next].toLowerCase()} in ${organisationName}.`, "success");
      router.refresh();
    });
  }

  return (
    <div className="space-y-1.5">
      <select
        aria-label="Agent type"
        value={value}
        disabled={pending}
        onChange={(event) => change(event.target.value as AgentLevel)}
        className="h-10 w-full max-w-xs rounded-control border border-zk-border bg-zk-surface px-3 text-sm font-semibold text-zk-text disabled:opacity-60"
      >
        {AGENT_LEVELS.map((option) => (
          <option key={option} value={option} disabled={option !== "working" && !canPromote && option !== value}>
            {AGENT_LEVEL_LABELS[option]}
          </option>
        ))}
      </select>
      <p className="text-xs text-zk-muted">
        Its type in {organisationName}.{canPromote ? null : " Only an organisation admin can make it a manager or merger."}
      </p>
    </div>
  );
}
