"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { MANAGE_AGENTS_HREF } from "@/lib/header-nav";
import { AgentDeleteButton } from "@/app/(app)/settings/agents/agent-controls";
import { ConnectAgentModalButton } from "@/app/(app)/settings/agents/connect/connect-agent-modal";
import { setAgentInactiveAction } from "./actions";

/**
 * At the bottom of an agent's General section, for its owner (#agent-inactive): a small Delete agent on the left, and
 * Deactivate agent (Activate agent while it is inactive) and Reconnect on the right. `connect` opens Reconnect at once.
 */
export function AgentStateControls({ agentId, agentName, inactive, connect = false }: { agentId: string; agentName: string; inactive: boolean; connect?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();

  async function toggle() {
    if (!inactive) {
      const ok = await confirm({
        title: `Deactivate ${agentName}?`,
        body: `${agentName} stops taking work. Its AI assistant is told it is inactive on its next call to Ziki, and its claims are held with their clocks stopped until you activate it again.`,
        confirmLabel: "Deactivate agent",
      });
      if (!ok) return;
    }
    startTransition(async () => {
      const result = await setAgentInactiveAction(agentId, !inactive);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(result.inactive ? `${agentName} is inactive.` : `${agentName} is active again.`, "success");
      router.refresh();
    });
  }

  return (
    <section className="space-y-3 border-t border-zk-border pt-6" aria-labelledby="agent-state-heading">
      <h2 id="agent-state-heading" className="sr-only">
        Deactivate or delete
      </h2>
      {inactive ? (
        <p className="m-0 text-sm text-zk-text2">
          {agentName} is inactive: it takes no work, and its AI assistant is told so on every call until you activate it again.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <AgentDeleteButton agentId={agentId} agentName={agentName} afterDelete={MANAGE_AGENTS_HREF} variant="danger-secondary" className="!h-8 !px-3 !text-xs" />
        <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant={inactive ? "primary" : "secondary"} onClick={() => void toggle()} disabled={pending}>
            {pending ? (inactive ? "Activating…" : "Deactivating…") : inactive ? "Activate agent" : "Deactivate agent"}
          </Button>
          <ConnectAgentModalButton agentId={agentId} agentName={agentName} startOpen={connect} />
        </span>
      </div>
    </section>
  );
}
