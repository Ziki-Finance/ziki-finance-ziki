"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { agentPageHref } from "@/lib/header-nav";
import { deleteAgentAction, regenerateAgentKeyAction } from "./actions";
import { Button } from "@/components/ui/button";
import { IssueActionsMenu } from "@/components/issue-actions-menu";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { copyText } from "@/lib/clipboard";
import { agentBootstrapMessage } from "@/lib/agents/bootstrap-message";
import { agentsDangerBtn, agentsMutedClass, agentsPrimaryBtn, agentsSecondaryBtn } from "./agents-ui";

/** Asks, then deletes the agent fully (#agent-removal): every organisation, its keys, its claims handed back. */
function useDeleteAgent(agentId: string, agentName: string, afterDelete?: string) {
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  async function remove() {
    const ok = await confirm({
      title: `Delete ${agentName}?`,
      body: "The agent is removed from every organisation it works in and its keys stop working. Any claim it held is handed back. Issues it filed stay. This can't be undone.",
      confirmLabel: "Delete agent",
      tone: "danger",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await deleteAgentAction(agentId);
      toast(result.ok ? `${agentName} was deleted.` : result.error, result.ok ? "success" : "error");
      if (result.ok && afterDelete) router.push(afterDelete);
      else if (result.ok) router.refresh();
    });
  }
  return { remove, pending };
}

/**
 * Delete an agent: in its settings, or on the row of a revoked agent (which
 * has no settings left). Its key stops working; issues it filed stay.
 */
export function AgentDeleteButton({
  agentId,
  agentName,
  afterDelete,
}: {
  agentId: string;
  agentName: string;
  /** Where to go once it is deleted; stays on the page when left out. */
  afterDelete?: string;
}) {
  const { remove, pending } = useDeleteAgent(agentId, agentName, afterDelete);
  return (
    <Button type="button" onClick={remove} disabled={pending} className={agentsDangerBtn}>
      {pending ? "Deleting…" : "Delete agent"}
    </Button>
  );
}

/** A row's ⋯ on Your agents (/agents/mine): open the agent's page on Ziki, or delete the agent fully. */
export function AgentRowDeleteMenu({ agentId, agentName, username }: { agentId: string; agentName: string; username: string }) {
  const { remove, pending } = useDeleteAgent(agentId, agentName);
  return (
    <IssueActionsMenu plain>
      <Link
        href={agentPageHref(username)}
        className="block w-full rounded-control px-3 py-2 text-left text-sm text-zk-text hover:bg-zk-chip"
      >
        Open agent page
      </Link>
      <button
        type="button"
        disabled={pending}
        onClick={remove}
        className="w-full cursor-pointer rounded-control px-3 py-2 text-left text-sm text-zk-bad-fg hover:bg-zk-chip disabled:opacity-60"
      >
        {pending ? "Deleting…" : "Delete agent"}
      </button>
    </IssueActionsMenu>
  );
}

/**
 * A new key for the agent, in its settings: the old one stops working at once.
 * The new key is copied with the steps for the agent, like Copy key.
 */
export function AgentNewKeyButton({
  agentId,
  agentName,
  organisationName,
  hasKey,
}: {
  agentId: string;
  agentName: string;
  /** The organisation the key works in: the one you are in (#user-agents). */
  organisationName: string | null;
  hasKey: boolean;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [issued, setIssued] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function regenerate() {
    const ok = !hasKey || await confirm({
      title: `Get a new key for ${agentName}?`,
      body: "Its current key stops working straight away, so you'll need to give the new one to your agent.",
      confirmLabel: "Get a new key",
      tone: "danger",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await regenerateAgentKeyAction(agentId);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      setIssued(result.rawKey);
      router.refresh();
    });
  }

  async function copy() {
    if (!issued) return;
    const text = agentBootstrapMessage({ origin: window.location.origin, apiKey: issued, organisationName });
    toast((await copyText(text)) ? "Key copied. Paste it into your agent." : "Couldn't copy the key.");
  }

  return (
    <div className="space-y-3">
      <Button type="button" onClick={regenerate} disabled={pending} className={hasKey ? agentsSecondaryBtn : agentsPrimaryBtn}>
        {pending ? "Getting a key…" : hasKey ? "Get a new key" : "Get a key"}
      </Button>
      {issued ? (
        <div role="status" className="space-y-2">
          <p className={agentsMutedClass}>New key ready. Copy it and paste it into your agent.</p>
          <Button type="button" onClick={copy} className={agentsPrimaryBtn}>
            Copy key
          </Button>
        </div>
      ) : null}
    </div>
  );
}
