"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { sendMessageAction } from "@/app/(app)/messages/actions";
import { Select } from "@/components/ui/select";

export type MessageableAgent = { id: string; name: string };

const primary =
  "inline-flex h-9 items-center justify-center rounded-control bg-electric-blue-strong px-4 text-[13px] font-semibold text-white hover:bg-zk-ink disabled:opacity-60";

/**
 * Send the prompt shown above it to one of your agents (#messages): it is queued in the agent's one thread, never a
 * new session. The text isn't repeated here; then a link opens the thread in Messages.
 */
export function SendToAgent({
  agents,
  prompt,
  bugId,
  heading = "Send to agent",
}: {
  agents: MessageableAgent[];
  prompt: string;
  bugId?: string | null;
  heading?: string;
}) {
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (agents.length === 0) return null;

  const send = () => {
    setError(null);
    startTransition(async () => {
      const result = await sendMessageAction({ agentId, body: prompt, bugId: bugId ?? null });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSent(result.threadId);
    });
  };

  return (
    <div className="flex flex-col gap-2" data-testid="send-to-agent">
      <span className="text-[13px] font-semibold text-zk-text">{heading}</span>
      {agents.length > 1 ? (
        <Select label="Agent" labelClassName="text-[12px] text-zk-text2" value={agentId} onChange={setAgentId} options={agents.map((agent) => ({ value: agent.id, label: agent.name }))} triggerClassName="h-9 text-[13px]" />
      ) : (
        <span className="text-[12px] text-zk-text2">To {agents[0]!.name}</span>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={send} disabled={pending || !agentId} className={primary}>
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="m-0 text-[13px] font-medium text-zk-bad-fg">
          {error}
        </p>
      ) : null}
      {sent ? (
        <p role="status" className="m-0 text-[13px] text-zk-ok-fg">
          Sent.{" "}
          <Link href={`/messages?thread=${encodeURIComponent(sent)}`} className="font-semibold text-zk-accent hover:underline">
            Open in Messages
          </Link>
        </p>
      ) : null}
    </div>
  );
}
