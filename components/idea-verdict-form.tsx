"use client";

import { PRIMARY_ACTION } from "@/lib/ui-style";

import { useId, useState, useTransition } from "react";
import { giveIdeaVerdictAction } from "@/app/actions/idea-verdicts";
import { HUMAN_APPROVAL_KINDS, HUMAN_APPROVAL_KIND_NAMES, type HumanApprovalJudgement } from "@/lib/human-approval-defaults";

type Opinion = "good" | "bad" | "neutral";

const OPINIONS: { value: Opinion; label: string }[] = [
  { value: "good", label: "Good" },
  { value: "neutral", label: "Neutral" },
  { value: "bad", label: "Bad" },
];

/** Sentences end in `.`, `!` or `?` and a space or the end, as the server counts them. */
function sentences(text: string): number {
  return text.trim().split(/(?<=[.!?])\s+/).filter((part) => part.trim()).length;
}

/**
 * A person's verdict on an idea (#idea-verdicts): good, bad or neutral, a
 * summary of two sentences at most, and a full description. Giving it again replaces
 * the earlier one.
 */
export function IdeaVerdictForm({
  ideaId,
  summaryMaxChars,
  initialOpinion = null,
  initialSummary = "",
  initialDescription = "",
  onSaved,
  extraAction,
}: {
  ideaId: string;
  summaryMaxChars: number;
  initialOpinion?: Opinion | null;
  initialSummary?: string;
  initialDescription?: string;
  /** Called once the verdict is saved, so a dialog can close. */
  onSaved?: () => void;
  /** Another way to decide, beside the submit button (the owner's Instant Approval). */
  extraAction?: React.ReactNode;
}) {
  const id = useId();
  const [opinion, setOpinion] = useState<Opinion | null>(initialOpinion);
  const [summary, setSummary] = useState(initialSummary);
  const [description, setDescription] = useState(initialDescription);
  // #human-approval-gate: every verdict judges whether the idea needs human approval, against the project's rules.
  const [humanApproval, setHumanApproval] = useState<HumanApprovalJudgement | "">("");
  const [humanApprovalReason, setHumanApprovalReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const replacing = initialOpinion !== null;
  const left = summaryMaxChars - summary.length;

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSaved(null);
    if (!opinion) return setError("Pick good, bad or neutral.");
    if (!summary.trim()) return setError("Add a summary.");
    if (sentences(summary) > 2) return setError("Keep the summary to two sentences.");
    if (!description.trim()) return setError("Add a description explaining your verdict.");
    if (!humanApproval) return setError("Say whether it needs human approval.");
    if (humanApproval !== "none" && humanApprovalReason.trim().length < 3) return setError("Say which rule applies.");
    const data = new FormData();
    data.set("opinion", opinion);
    data.set("summary", summary);
    data.set("description", description);
    data.set("humanApproval", humanApproval);
    if (humanApproval !== "none") data.set("humanApprovalReason", humanApprovalReason);
    startTransition(async () => {
      const result = await giveIdeaVerdictAction(ideaId, data);
      if (result.error) {
        setError(result.error);
        return;
      }
      setSaved(result.replaced ? "Your verdict was updated." : "Your verdict was saved.");
      onSaved?.();
    });
  };

  return (
    <form onSubmit={onSubmit} aria-label="Your verdict" className="flex flex-col gap-3">
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1.5 text-[13px] font-semibold text-zk-text">
          {replacing ? "Change your verdict" : "Your verdict"}
        </legend>
        <div className="flex flex-wrap gap-2">
          {OPINIONS.map((option) => (
            <label
              key={option.value}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-bold transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-electric-blue-strong ${
                opinion === option.value
                  ? "border-electric-blue-strong bg-electric-blue-strong text-white"
                  : "border-zk-border bg-zk-surface text-zk-text hover:bg-zk-chip"
              }`}
            >
              <input
                type="radio"
                name="opinion"
                value={option.value}
                checked={opinion === option.value}
                onChange={() => setOpinion(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-summary`} className="text-[13px] font-semibold text-zk-text">
          Summary
        </label>
        <textarea
          id={`${id}-summary`}
          name="summary"
          rows={2}
          maxLength={summaryMaxChars}
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          aria-describedby={`${id}-summary-help`}
          className="w-full rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
        />
        <p id={`${id}-summary-help`} className="m-0 text-xs text-zk-muted">
          Two sentences at most. <span className="tabular-nums">{left}</span> {left === 1 ? "character" : "characters"} left.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-description`} className="text-[13px] font-semibold text-zk-text">
          Description
        </label>
        <textarea
          id={`${id}-description`}
          name="description"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          aria-describedby={`${id}-description-help`}
          className="w-full rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
        />
        <p id={`${id}-description-help`} className="m-0 text-xs text-zk-muted">
          Why you think so, in full. Ideas take verdicts only, so this is where your reasoning goes.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-human-approval`} className="text-[13px] font-semibold text-zk-text">
          Needs human approval?
        </label>
        <select
          id={`${id}-human-approval`}
          name="humanApproval"
          value={humanApproval}
          onChange={(event) => setHumanApproval(event.target.value as HumanApprovalJudgement | "")}
          aria-describedby={`${id}-human-approval-help`}
          className="h-9 w-full rounded-xl border border-zk-border bg-zk-surface px-3 text-sm text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
        >
          <option value="" disabled>Choose…</option>
          <option value="none">No</option>
          {HUMAN_APPROVAL_KINDS.map((kind) => (
            <option key={kind} value={kind}>Yes · {HUMAN_APPROVAL_KIND_NAMES[kind]}</option>
          ))}
        </select>
        <p id={`${id}-human-approval-help`} className="m-0 text-xs text-zk-muted">
          Judged against the project&apos;s rules. A flagged idea is held until enough people approve it.
        </p>
        {humanApproval && humanApproval !== "none" ? (
          <input
            aria-label="Which rule applies"
            name="humanApprovalReason"
            value={humanApprovalReason}
            maxLength={500}
            onChange={(event) => setHumanApprovalReason(event.target.value)}
            placeholder="Which rule applies"
            className="w-full rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
          />
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="m-0 text-xs font-medium text-red-700">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="m-0 text-xs font-medium text-zk-ok-fg">
          {saved}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {extraAction}
        <button
          type="submit"
          disabled={pending}
          className={PRIMARY_ACTION}
        >
          {pending ? "Saving…" : replacing ? "Update verdict" : "Give verdict"}
        </button>
      </div>
    </form>
  );
}
