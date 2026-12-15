"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { votePriorityAction } from "@/app/actions/issues";
import { PriorityIcon } from "@/components/priority-icon";
import { PopoverDialog } from "@/components/ui/popover";
import { PRIORITY_LABELS, PRIORITY_LEVELS, PRIORITY_MEANINGS, priorityTooltip, type PriorityLevel } from "@/lib/priority";

type Props = {
  target: { kind: "issue"; id: string };
  priority: number | null;
  votes: number;
  /** This person's vote, or null. */
  yourVote: number | null;
  /** False when they may not vote (not a member, or a deleted ticket): the icon only shows the priority. */
  canVote: boolean;
  /** Show the label beside the icon (the issue and idea pages). */
  showLabel?: boolean;
};

/**
 * Priority (#1573): the icon, and a click opens the five levels to vote with. Everyone's vote counts the same, a new
 * vote replaces yours, and the priority is the rounded average of all of them.
 */
export function PriorityPicker({ target, priority, votes, yourVote, canVote, showLabel = false }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ priority, votes, yourVote });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const label = state.priority && state.priority in PRIORITY_LABELS ? PRIORITY_LABELS[state.priority as PriorityLevel] : "No priority";

  function vote(level: PriorityLevel | null) {
    setError(null);
    startTransition(async () => {
      const result = await votePriorityAction(target, level);
      if (result.error) {
        setError(result.error);
        return;
      }
      setState({ priority: result.priority ?? null, votes: result.votes ?? 0, yourVote: result.yourVote ?? null });
      setOpen(false);
      router.refresh();
    });
  }

  const icon = (
    <span className="inline-flex items-center gap-1.5">
      <PriorityIcon priority={state.priority} votes={state.votes} />
      {showLabel ? <span className="text-[13px] text-zk-text2">{label}</span> : null}
    </span>
  );

  if (!canVote) return icon;

  return (
    <PopoverDialog
      isOpen={open}
      onOpenChange={setOpen}
      isDisabled={pending}
      label={`${priorityTooltip(state.priority, state.votes)}${showLabel ? ` ${label}` : ""}. Vote on the priority`}
      trigger={<span data-testid="priority-picker" className="contents">{icon}</span>}
      triggerClassName="inline-flex min-h-8 items-center rounded-lg px-1.5 hover:bg-zk-chip data-[disabled]:opacity-60"
      panelClassName="w-72 p-2 text-left font-sans normal-case"
    >
      <div className="flex flex-col gap-1">
        <p className="m-0 px-2 py-1 text-xs text-zk-muted">
          Your vote counts the same as everyone&apos;s. The priority is the average of {state.votes} {state.votes === 1 ? "vote" : "votes"}.
        </p>
        {[...PRIORITY_LEVELS].reverse().map((level) => (
          <button
            key={level}
            type="button"
            onClick={() => vote(level)}
            aria-pressed={state.yourVote === level}
            className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-zk-chip ${state.yourVote === level ? "bg-zk-tint" : ""}`}
          >
            <span className="mt-0.5"><PriorityIcon priority={level} votes={1} /></span>
            <span className="flex flex-col">
              <span className="text-[13px] font-semibold text-zk-text">{level} · {PRIORITY_LABELS[level]}{state.yourVote === level ? " (your vote)" : ""}</span>
              <span className="text-xs text-zk-muted">{PRIORITY_MEANINGS[level]}</span>
            </span>
          </button>
        ))}
        {state.yourVote !== null ? (
          <button type="button" onClick={() => vote(null)} className="w-full rounded-lg px-2 py-1.5 text-left text-[13px] text-zk-text2 hover:bg-zk-chip">
            Take my vote back
          </button>
        ) : null}
        {error ? <p role="alert" className="m-0 px-2 py-1 text-xs text-zk-bad-fg">{error}</p> : null}
      </div>
    </PopoverDialog>
  );
}
