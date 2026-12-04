"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { revokeAgentAction } from "../actions";
import { RelativeTime } from "@/components/relative-time";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { agentsDangerBtn, agentsSurface } from "../agents-ui";

export type AtLimitAgent = {
  id: string;
  name: string;
  model: string | null;
  paused: boolean;
  /** When one of its keys was last used; null if it never connected. */
  lastActiveAt: string | null;
  /** Issues it claimed in the last 30 days. */
  claimsLast30Days: number;
};

/**
 * At the agent cap (#511) approving is refused, so the approval page lists the person's agents, least active
 * first, each with Revoke: revoking one frees the slot and the page refreshes.
 */
export function AtLimitAgents({ agents, max }: { agents: AtLimitAgent[]; max: number }) {
  return (
    <section className={`${agentsSurface} space-y-3 p-4 sm:p-6`} aria-labelledby="at-limit-heading">
      <div className="space-y-1">
        <h2 id="at-limit-heading" className="text-lg font-extrabold text-zk-text">
          You have {agents.length} of {max} agents
        </h2>
        <p className="text-sm text-zk-text2">Revoke one to approve this agent. Pausing doesn&apos;t free a slot.</p>
      </div>
      <ul className="m-0 flex list-none flex-col divide-y divide-zk-border p-0">
        {agents.map((agent) => <AtLimitRow key={agent.id} agent={agent} />)}
      </ul>
    </section>
  );
}

function AtLimitRow({ agent }: { agent: AtLimitAgent }) {
  const [pending, startTransition] = useTransition();
  const confirm = useConfirm();
  const toast = useToast();
  const router = useRouter();

  async function revoke() {
    const ok = await confirm({
      title: `Revoke ${agent.name}?`,
      body: "Its keys stop working and any issue it holds is handed back. You can delete it later from Your agents.",
      confirmLabel: "Revoke",
      tone: "danger",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await revokeAgentAction(agent.id);
      toast(result.ok ? `${agent.name} was revoked.` : result.error, result.ok ? "success" : "error");
      if (result.ok) router.refresh();
    });
  }

  return (
    <li className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="m-0 truncate text-sm font-semibold text-zk-text">
          {agent.name}
          {agent.paused ? <span className="font-normal text-zk-muted"> · paused</span> : null}
        </p>
        <p className="m-0 truncate text-xs text-zk-muted">
          {agent.model ? `${agent.model} · ` : ""}
          {agent.lastActiveAt ? (
            <>
              Last active <RelativeTime date={agent.lastActiveAt} />
            </>
          ) : (
            "Never connected"
          )}
          {" · "}
          <span className="tabular-nums">{agent.claimsLast30Days}</span>{" "}
          {agent.claimsLast30Days === 1 ? "issue" : "issues"} taken in 30 days
        </p>
      </div>
      <button type="button" className={agentsDangerBtn} disabled={pending} onClick={revoke}>
        {pending ? "Revoking…" : "Revoke"}
      </button>
    </li>
  );
}
