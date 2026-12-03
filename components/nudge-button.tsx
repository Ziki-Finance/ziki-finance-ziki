"use client";

import { useState, useTransition } from "react";
import { nudgeAgentAction } from "@/app/(app)/agent/[username]/actions";

/**
 * Nudge a stuck agent (#online-agents): one click sends it a message asking
 * where it is (#605: its owner or an organisation admin may), which it reads on
 * its next poll. The button then says it was sent, or why it wasn't.
 */
export function NudgeButton({
  agentId,
  note,
  label,
  className,
}: {
  agentId: string;
  /** The message to send (nudgeNote). */
  note: string;
  label: string;
  className: string;
}) {
  const [state, setState] = useState<{ sent: boolean; error: string | null }>({ sent: false, error: null });
  const [pending, startTransition] = useTransition();
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5">
      <button
        type="button"
        disabled={pending || state.sent}
        onClick={() =>
          startTransition(async () => {
            const result = await nudgeAgentAction(agentId, note);
            setState(result.ok ? { sent: true, error: null } : { sent: false, error: result.error });
          })
        }
        className={className}
      >
        {pending ? "Nudging…" : state.sent ? "Nudged" : label}
      </button>
      <span role="status" className={`max-w-[12rem] text-right text-[11px] ${state.error ? "text-zk-bad-fg" : "text-zk-muted"}`}>
        {state.error ?? (state.sent ? "It reads it on its next check-in" : "")}
      </span>
    </span>
  );
}
