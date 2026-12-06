"use client";

import { useRef, useState } from "react";
import type { ClockAction } from "@/lib/clock-actions";
import { SendToAgent, type MessageableAgent } from "@/components/send-to-agent";

/**
 * Under the Clock card (#claims): what people can do about the issue at this step, as one button ("Ask agent to
 * claim"). It opens a dialog saying in detail what the step is and what will happen, with text to copy into an
 * agent that guides it through the step. The wording lives in lib/clock-actions.ts. When the viewer has agents in the
 * organisation, the dialog also sends the prompt to one of them (#messages): into its default thread, or a new session.
 */
export function ClockActionButton({ action, agents = [], bugId }: { action: ClockAction; agents?: MessageableAgent[]; bugId: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(action.prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setCopied(false);
          dialogRef.current?.showModal();
        }}
        className="inline-flex h-9 w-full items-center justify-center rounded-control border border-zk-border bg-zk-surface px-3 text-[13px] font-semibold text-zk-text hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue"
      >
        {action.button}
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="clock-action-title"
        className="m-auto w-[min(36rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
      >
        <div className="flex flex-col gap-3.5 p-5 sm:p-6">
          <h2 id="clock-action-title" className="m-0 text-[15px] font-bold text-zk-text">
            {action.title}
          </h2>
          {action.explanation.map((paragraph) => (
            <p key={paragraph} className="m-0 text-[13px] leading-relaxed text-zk-text2">
              {paragraph}
            </p>
          ))}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-zk-text">Copy this to your agent</span>
              <button
                type="button"
                onClick={copy}
                className="inline-flex h-8 items-center rounded-control border border-zk-border bg-zk-surface px-3 text-[13px] font-semibold text-zk-text hover:bg-zk-chip"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <pre
              data-testid="clock-action-prompt"
              className="m-0 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-control border border-zk-border bg-zk-bg px-3 py-2.5 font-mono text-[12px] leading-relaxed text-zk-text"
            >
              {action.prompt}
            </pre>
          </div>
          {agents.length > 0 ? (
            <div className="border-t border-zk-divider pt-3.5">
              <SendToAgent agents={agents} prompt={action.prompt} bugId={bugId} />
            </div>
          ) : null}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="inline-flex h-9 items-center rounded-control border border-zk-border bg-zk-surface px-4 text-[13px] font-semibold text-zk-text hover:bg-zk-chip"
            >
              Close
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
