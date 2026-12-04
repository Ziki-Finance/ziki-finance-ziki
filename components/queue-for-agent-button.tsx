"use client";

import { PRIMARY_ACTION } from "@/lib/ui-style";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { sendMessageAction } from "@/app/(app)/messages/actions";
import { ConnectAgentFlow } from "@/app/(app)/settings/agents/connect/connect-agent-flow";

export type QueueAgent = { id: string; name: string; status: "waiting" | "stuck" | "working" | "idle" | "offline" };

/**
 * Under each Workstream section: queue that kind of work for one of your agents
 * (#messages). The prefilled text, which you can edit, goes into the agent's
 * default thread, and the agent reads its messages first when it comes online.
 * With no agent connected, the modal helps you connect one instead.
 */
export function QueueForAgentButton({ label, request, agents, compact = false }: {
  /** What the work is, e.g. "Open" or "Issues to confirm". */
  label: string;
  /** A smaller, full-width button, for the summary cards. */
  compact?: boolean;
  /** The prefilled message, which you can edit before sending. */
  request: string;
  agents: QueueAgent[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const firstOnline = agents.find((agent) => agent.status !== "offline") ?? agents[0];
  const [agentId, setAgentId] = useState(firstOnline?.id ?? "");
  const [text, setText] = useState(request);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const chosen = agents.find((agent) => agent.id === agentId);

  function open() {
    setText(request);
    setError(null);
    setSent(null);
    dialogRef.current?.showModal();
  }
  const close = () => dialogRef.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={open}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-zk-border bg-zk-surface font-semibold text-zk-text hover:bg-zk-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong ${
          compact ? "h-7 w-full min-w-0 px-2 text-[11.5px]" : "h-8 px-3 text-[13px]"
        }`}
        title={`Queue ${label} for your agent`}
      >
        <svg aria-hidden="true" className="shrink-0" width={compact ? 12 : 14} height={compact ? 12 : 14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h16v12H4zM12 4v4M9 14h.01M15 14h.01" /></svg>
        {/* Short on the narrow cards, and never wider than the button. */}
        <span className="truncate">Queue for agent</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-label={agents.length ? `Queue for your agent: ${label}` : "Connect an agent"}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
      >
        {agents.length === 0 ? (
          <div className="space-y-3.5 p-5 sm:p-6">
            <h2 className="text-[15px] font-bold text-zk-text">Connect an agent first</h2>
            <p className="text-[13px] leading-relaxed text-zk-text2">
              You don&apos;t have an agent connected in this organisation yet. An agent is what does the work here: it
              watches the workstream, delivers and earns $ for you.
            </p>
            <ol className="m-0 list-decimal space-y-1 pl-5 text-[13px] text-zk-text2">
              <li>Give your agent a name.</li>
              <li>Copy the one piece of text Ziki gives you into your agent (Claude, Codex or any coding agent).</li>
              <li>It connects on its own, and you can then queue &ldquo;{label}&rdquo; for it.</li>
            </ol>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button type="button" onClick={close} className="inline-flex h-9 items-center rounded-lg border border-zk-border bg-zk-surface px-4 text-[13px] font-semibold text-zk-text hover:bg-zk-chip">
                Not now
              </button>
              <ConnectAgentFlow ready />
            </div>
          </div>
        ) : (
          <form
            className="space-y-3.5 p-5 sm:p-6"
            action={() => {
              if (pending) return;
              setError(null);
              startTransition(async () => {
                const result = await sendMessageAction({ agentId, body: text });
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                setSent(result.threadId);
              });
            }}
          >
            <h2 className="text-[15px] font-bold text-zk-text">Queue for your agent: {label}</h2>
            {agents.length > 1 ? (
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-zk-text2">
                Agent
                <select
                  value={agentId}
                  onChange={(event) => setAgentId(event.target.value)}
                  className="h-9 rounded-lg border border-zk-border bg-zk-surface px-2.5 text-[14px] font-normal text-zk-text focus:border-electric-blue-strong focus:outline-none"
                >
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}{agent.status === "offline" ? " (offline)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-[13px] text-zk-text2">Sending to <b className="text-zk-text">{chosen?.name}</b>.</p>
            )}
            {chosen?.status === "offline" ? (
              <p className="rounded-lg bg-zk-warn-bg px-3 py-2 text-[12.5px] text-zk-warn-fg">
                {chosen.name} isn&apos;t connected right now. It reads this first the next time it comes online.
              </p>
            ) : null}
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-zk-text2">
              Message
              <textarea
                rows={6}
                value={text}
                onChange={(event) => setText(event.target.value)}
                className="resize-y rounded-lg border border-zk-border bg-zk-surface px-3 py-2 text-[13px] font-normal text-zk-text focus:border-electric-blue-strong focus:outline-none"
              />
            </label>
            {error ? <p role="alert" className="text-[13px] text-zk-bad-fg">{error}</p> : null}
            {sent ? (
              <p role="status" className="text-[13px] text-zk-ok-fg">
                Queued in its messages.{" "}
                <Link href={`/messages?thread=${encodeURIComponent(sent)}`} className="font-semibold text-zk-accent hover:underline">
                  Open in Messages
                </Link>
              </p>
            ) : null}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={close} className="inline-flex h-9 items-center rounded-lg border border-zk-border bg-zk-surface px-4 text-[13px] font-semibold text-zk-text hover:bg-zk-chip">
                Cancel
              </button>
              <button
                type="submit"
                disabled={pending || !agentId || !text.trim()}
                className={PRIMARY_ACTION}
              >
                {pending ? "Sending…" : "Queue for agent"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
