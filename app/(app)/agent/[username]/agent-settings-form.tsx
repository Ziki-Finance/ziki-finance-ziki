"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { AgentLevel } from "@prisma/client";
import { AGENT_LEVEL_LABELS } from "@/lib/agents/levels";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { setAgentLevelAction } from "@/app/(app)/settings/agents/actions";
import { agentsLabelClass } from "@/app/(app)/settings/agents/agents-ui";

/** The agent's level on its edit page. It saves as soon as you pick one; a level the viewer may not set is shown but disabled. */
export function AgentLevelForm({
  agentId,
  name,
  level,
  levels,
  organisationId,
}: {
  agentId: string;
  name: string;
  level: AgentLevel;
  /** The organisation whose class this is (#user-agents). */
  organisationId: string;
  /** The levels this viewer may set. */
  levels: AgentLevel[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [current, setCurrent] = useState(level);
  const [pending, startTransition] = useTransition();

  function changeLevel(next: AgentLevel) {
    const previous = current;
    setCurrent(next);
    startTransition(async () => {
      const result = await setAgentLevelAction(agentId, next, organisationId);
      if (!result.ok) {
        setCurrent(previous);
        toast(result.error, "error");
        return;
      }
      toast(`${name} is now a ${AGENT_LEVEL_LABELS[next].toLowerCase()}.`, "success");
      router.refresh();
    });
  }

  return (
    <Select
      label="Level"
      labelClassName={`${agentsLabelClass} mb-0.5`}
      className="max-w-xs"
      value={current}
      disabled={pending}
      onChange={(next) => changeLevel(next as AgentLevel)}
      options={[...new Set([current, ...levels])].map((option) => ({ value: option, label: AGENT_LEVEL_LABELS[option], disabled: !levels.includes(option) }))}
    />
  );
}
