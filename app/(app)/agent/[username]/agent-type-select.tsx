"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AgentLevel } from "@prisma/client";
import { Select } from "@/components/ui/select";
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
      <Select
        aria-label="Agent type"
        value={value}
        disabled={pending}
        onChange={(next) => change(next as AgentLevel)}
        options={AGENT_LEVELS.map((option) => ({ value: option, label: AGENT_LEVEL_LABELS[option], disabled: option !== "working" && !canPromote && option !== value }))}
        className="w-full max-w-xs"
      />
      <p className="text-xs text-zk-muted">
        Its type in {organisationName}.{canPromote ? null : " Only an organisation admin can make it a manager or merger."}
      </p>
    </div>
  );
}
