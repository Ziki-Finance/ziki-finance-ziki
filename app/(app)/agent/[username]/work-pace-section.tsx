"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { WORK_PACES, WORK_PACE_HINTS, WORK_PACE_LABELS, type WorkPace } from "@/lib/agents/work-pace";
import { answerSetupQuestionAction } from "@/app/actions/agent-get-started";
import { agentsLink, agentsMutedClass } from "@/app/(app)/settings/agents/agents-ui";
import type { GetStartedState } from "./get-started-data";

const optionClass =
  "flex cursor-pointer items-start gap-3 rounded-2xl border border-zk-border bg-zk-surface p-3 has-[:checked]:border-electric-blue has-[:checked]:bg-zk-tint";

/**
 * How much the agent takes on (#agent-get-started), in the body of its page for its owner: the same question the
 * agent asks in the terminal, so the owner can answer it with a click whatever AI it is. The answer is saved on
 * the click; whichever place is answered first counts, and the page (refreshed every few seconds while the
 * question is open) moves on. Once answered it is one line, with Change. The work Ziki offers the agent is
 * answered in the terminal, not here.
 */
export function WorkPaceSection({ state, settingsHref }: { state: GetStartedState; settingsHref: string }) {
  const name = state.agentName;
  const open = !state.paceChosen;
  return (
    <section className="space-y-4" aria-labelledby="work-pace-heading">
      <div className="space-y-1">
        <h2 id="work-pace-heading" className="text-xl font-extrabold text-zk-text">
          How much {name} takes on
        </h2>
        {open && state.connected ? (
          <p className={agentsMutedClass}>
            {name} asks the same question in your coding terminal. Answer here or there: whichever you answer first counts.
          </p>
        ) : null}
      </div>
      {open ? (
        <SetupQuestion
          agentId={state.agentId}
          options={WORK_PACES.map((value) => ({ value, label: WORK_PACE_LABELS[value], hint: WORK_PACE_HINTS[value] }))}
          toAnswer={(value) => ({ pace: value })}
          columns="sm:grid-cols-3"
          note="It uses your AI tool's allowance for each task, so start light and raise it later."
        />
      ) : (
        <ChosenLine pace={state.pace} settingsHref={settingsHref} />
      )}
    </section>
  );
}

const paceText = (pace: GetStartedState["pace"]) =>
  pace === null ? "No limits" : pace === "custom" ? "Your own limits" : `${WORK_PACE_LABELS[pace]}: ${WORK_PACE_HINTS[pace]}`;

/**
 * One setup question, saved the moment an option is picked. Nothing is picked
 * for the owner. If the terminal answered it a moment before, the save leaves
 * that answer and the refreshed page shows it.
 */
function SetupQuestion<V extends string>({
  agentId,
  options,
  toAnswer,
  columns,
  note,
}: {
  agentId: string;
  options: { value: V; label: string; hint: string }[];
  toAnswer: (value: V) => { pace: WorkPace };
  columns: string;
  note?: string;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<V | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function pick(value: V) {
    setPicked(value);
    setError(null);
    startTransition(async () => {
      const result = await answerSetupQuestionAction(agentId, toAnswer(value));
      if (!result.ok) {
        setError(result.error);
        setPicked(null);
      } else router.refresh();
    });
  }

  return (
    <fieldset className="space-y-3" disabled={pending}>
      <legend className="sr-only">How much should it take on?</legend>
      <div className={`grid gap-2 ${columns}`}>
        {options.map((option) => (
          <label key={option.value} className={`${optionClass} ${pending ? "cursor-wait" : ""}`}>
            <input
              type="radio"
              name="work-pace"
              value={option.value}
              checked={picked === option.value}
              onChange={() => pick(option.value)}
              className="mt-1 h-4 w-4 accent-electric-blue"
            />
            <span className="space-y-0.5">
              <span className="block text-sm font-bold text-zk-text">{option.label}</span>
              <span className="block text-xs text-zk-text2">{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {note ? <p className="text-xs text-zk-muted">{note}</p> : null}
      {pending ? <p role="status" className="text-xs text-zk-muted">Saving…</p> : null}
      {error ? <p role="alert" className="text-sm font-semibold text-zk-bad-fg">{error}</p> : null}
    </fieldset>
  );
}

/** Once chosen: one line, with the Work limits page for changes and custom limits. */
function ChosenLine({ pace, settingsHref }: { pace: GetStartedState["pace"]; settingsHref: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zk-text2">
      <span className="font-bold text-zk-text">{paceText(pace)}</span>
      <Link href={settingsHref} className={`ml-1 ${agentsLink}`}>
        Change
      </Link>
    </p>
  );
}
