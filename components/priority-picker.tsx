"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { votePriorityAction } from "@/app/actions/issues";
import { PriorityIcon } from "@/components/priority-icon";
import { PRIORITY_LABELS, PRIORITY_LEVELS, PRIORITY_MEANINGS, priorityTooltip, type PriorityLevel } from "@/lib/priority";

type Props = {
  target: { kind: "issue" | "idea"; id: string };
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
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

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
    <span ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${priorityTooltip(state.priority, state.votes)}${showLabel ? ` ${label}` : ""}. Vote on the priority`}
        data-testid="priority-picker"
        className="inline-flex min-h-8 items-center rounded-lg px-1.5 hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-electric-blue disabled:opacity-60"
        disabled={pending}
      >
        {icon}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Vote on the priority"
          className="absolute right-0 top-full z-50 mt-1.5 flex w-72 flex-col gap-1 rounded-2xl border border-zk-border bg-zk-surface p-2 text-left font-sans normal-case"
        >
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
      ) : null}
    </span>
  );
}
