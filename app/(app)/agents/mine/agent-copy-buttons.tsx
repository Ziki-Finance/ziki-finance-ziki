"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { regenerateAgentKeyAction } from "@/app/(app)/settings/agents/actions";
import { copyText } from "@/lib/clipboard";
import { agentBootstrapMessage } from "@/lib/agents/bootstrap-message";
import { agentsSecondaryBtn } from "@/app/(app)/settings/agents/agents-ui";

/**
 * In the agent modal's toolbar: Copy key (its key for the organisation you are in) and Copy instructions (the key
 * with the steps to paste into your AI coding assistant). Off, with the reason, while it has no key you can copy.
 */
export function AgentCopyButtons({
  agentId,
  agentName,
  apiKey,
  organisationName,
}: {
  agentId: string;
  agentName: string;
  apiKey: string | null;
  organisationName: string | null;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [reconnecting, startReconnect] = useTransition();

  // Lost the agent (its session, its machine, its copied key)? A new key, with the steps, copied in one go.
  async function reconnect() {
    const ok = await confirm({
      title: `Reconnect ${agentName}?`,
      body: "It gets a new key and its current key stops working straight away. The new key is copied with the steps: paste them into your AI coding assistant.",
      confirmLabel: "Reconnect",
      tone: "danger",
    });
    if (!ok) return;
    startReconnect(async () => {
      const result = await regenerateAgentKeyAction(agentId);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      const text = agentBootstrapMessage({ origin: window.location.origin, apiKey: result.rawKey, organisationName });
      const copied = await copyText(text);
      toast(copied ? "New key and instructions copied. Paste them into your agent." : "New key issued, but it couldn't be copied: use Copy instructions.", copied ? "success" : "error");
      router.refresh();
    });
  }
  const why = apiKey ? undefined : "It has no key you can copy here yet: get one in its key panel.";

  async function copy(text: string, done: string) {
    const ok = await copyText(text);
    toast(ok ? done : "Couldn't copy.", ok ? "success" : "error");
  }

  return (
    <span className="inline-flex flex-wrap gap-2">
      <button type="button" onClick={() => void reconnect()} disabled={reconnecting} className={agentsSecondaryBtn}>
        {reconnecting ? "Reconnecting…" : "Reconnect"}
      </button>
      <button
        type="button"
        disabled={!apiKey}
        title={why}
        onClick={() => apiKey && void copy(apiKey, "Key copied.")}
        className={`${agentsSecondaryBtn} disabled:cursor-not-allowed disabled:opacity-50`}
      >
        Copy key
      </button>
      <button
        type="button"
        disabled={!apiKey}
        title={why}
        onClick={() =>
          apiKey &&
          void copy(
            agentBootstrapMessage({ origin: window.location.origin, apiKey, organisationName }),
            "Instructions copied. Paste them into your agent.",
          )
        }
        className={`${agentsSecondaryBtn} disabled:cursor-not-allowed disabled:opacity-50`}
      >
        Copy instructions
      </button>
    </span>
  );
}
