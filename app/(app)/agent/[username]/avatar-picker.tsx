"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AgentAvatar } from "@/components/agent-avatar";
import { useToast } from "@/components/ui/toast";
import { AGENT_AVATARS, avatarFor } from "@/lib/agents/avatars";
import { agentsMutedClass } from "@/app/(app)/settings/agents/agents-ui";
import { setAgentAvatarAction } from "./actions";

const GROUPS = [
  ["people", "People"],
  ["animals", "Animals"],
  ["others", "And more"],
] as const;

/**
 * The avatar library in the agent's modal (#avatar-library), in its main panel: every character, by group. Picking one
 * links the agent to it at once; its figure in the sidebar, the agents bar and everywhere else follow.
 */
export function AvatarPicker({
  agentId,
  agentName,
  avatar,
  available,
}: {
  agentId: string;
  agentName: string;
  avatar: string | null;
  /** The library's ids, as the `Avatar` table has them. */
  available: string[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [current, setCurrent] = useState(avatarFor(agentId, avatar));
  const [pending, startTransition] = useTransition();
  const inLibrary = new Set(available);

  function pick(next: string) {
    if (next === current) return;
    const previous = current;
    setCurrent(next);
    startTransition(async () => {
      const result = await setAgentAvatarAction(agentId, next);
      if (!result.ok) {
        setCurrent(previous);
        toast(result.error, "error");
        return;
      }
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="avatar-picker-heading" className="space-y-6">
      <div className="space-y-1">
        <h2 id="avatar-picker-heading" className="text-xl font-extrabold text-zk-text">
          Character
        </h2>
        <p className={agentsMutedClass}>Pick how {agentName} looks, here, in the agents bar and wherever it appears.</p>
      </div>
      {GROUPS.map(([group, title]) => {
        const options = AGENT_AVATARS.filter((option) => option.group === group && inLibrary.has(option.key));
        if (options.length === 0) return null;
        return (
          <div key={group} className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-zk-muted">{title}</h3>
            <div role="radiogroup" aria-label={title} className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
              {options.map((option) => {
                const on = option.key === current;
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={pending && !on}
                    onClick={() => pick(option.key)}
                    className={`group flex flex-col items-center gap-1.5 rounded-2xl p-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue ${
                      on ? "bg-zk-tint text-zk-accent ring-2 ring-electric-blue-strong" : "text-zk-text2 hover:bg-zk-chip"
                    }`}
                  >
                    <AgentAvatar agentId={agentId} avatar={option.key} size={64} />
                    <span className="text-center leading-tight">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
