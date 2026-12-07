import { Fragment, type ReactNode } from "react";
import { decisionStageInfo, pipelineStages, type DecisionStage } from "@/lib/decision-stages";
import type { JevJudgementView } from "@/lib/jev-judgement";

/** Most steps the side rail's progress shows. */
const MAX_NODES = 6;

/**
 * The issue's progress in the side rail's Status card (#status-progress): the progress report, abridged to at most six
 * steps down a line. Shown newest first. Earlier steps that are done fold into the last node ("Idea → Open, done"); the current step is
 * marked now (or set back, in amber); the next ones are hollow. Each step says how many entries it has.
 */
export function StatusProgress({
  currentStage,
  setback = false,
  entryCounts = {},
  live,
  events,
  unconfirmed = false,
  details = {},
}: {
  currentStage: DecisionStage;
  setback?: boolean;
  entryCounts?: Partial<Record<DecisionStage, number>>;
  /** On a Live issue: where its fix really is, in place of the Live step's count. */
  live?: { caption: string };
  /**
   * How the issue came to be at its current step (a delivery, the pull request on GitHub, a send-back), newest first:
   * steps of their own just below it, so the line reads upward in the order things happened. Each a `ProgressEvent`.
   */
  events?: ReactNode;
  /** Past Requires confirmation without being confirmed (an owner opened or assigned it first): that step shows, in amber, Needs confirmation. */
  unconfirmed?: boolean;
  /** More to read under a step, behind a toggle: Jev's judgement under Requires confirmation (#1636). */
  details?: Partial<Record<DecisionStage, ReactNode>>;
}) {
  const steps = pipelineStages(currentStage);
  const current = steps.indexOf(currentStage);
  // A window of six around the current step, at most two done steps before it; the rest done before fold into one.
  const start = Math.max(0, Math.min(current - 2, steps.length - MAX_NODES));
  const shown = steps.slice(start, start + MAX_NODES);
  const folded = steps.slice(0, start);

  // Newest first (#status-progress): the step it is at on top, the steps before it below, the folded ones last.
  const nodes = shown.map((stage, index) => {
    const at = start + index;
    const owed = unconfirmed && stage === "confirm" && at < current;
    const state: NodeState = owed ? "owed" : at < current ? "done" : at > current ? "todo" : setback ? "warn" : "now";
    const count = entryCounts[stage];
    const [one, many] = decisionStageInfo[stage].entry;
    const counted = count !== undefined && (state !== "todo" || count > 0) ? `${count} ${count === 1 ? one : many}` : null;
    // Delivered says what it waits for: review, by judgements.
    const caption = stage === "live" && live
      ? live.caption
      : stage === "delivered" ? (counted ? `Requires review · ${counted}` : "Requires review") : counted;
    return { key: stage as string, state, label: owed ? "Needs confirmation" : decisionStageInfo[stage].label, caption, details: details[stage] ?? null };
  });
  if (folded.length > 0) {
    nodes.unshift({ key: "folded", state: "done", label: `${decisionStageInfo[folded[0]].label} → ${decisionStageInfo[folded.at(-1)!].label}`, caption: "Done", details: folded.map((stage) => details[stage]).find(Boolean) ?? null });
  }
  nodes.reverse();

  return (
    <ol aria-label="Progress" className="m-0 mt-1 flex list-none flex-col p-0">
      {nodes.map((node, index) => (
        <Fragment key={node.key}>
          <Node state={node.state} label={node.label} caption={node.caption} details={node.details} last={index === nodes.length - 1 && !(node.key === currentStage && events)} />
          {node.key === currentStage ? events : null}
        </Fragment>
      ))}
    </ol>
  );
}

/** `owed`: a step passed over that still has to happen (an issue worked on before it was confirmed), in amber. */
type NodeState = "done" | "now" | "warn" | "owed" | "todo";

function Node({ state, label, caption, details, last }: { state: NodeState; label: string; caption: string | null; details?: ReactNode; last: boolean }) {
  // A done step is a solid green circle with a check; the others are hollow, on the panel's colour.
  const ring = state === "now" ? "border-zk-ok-fg bg-zk-surface" : state === "warn" || state === "owed" ? "border-zk-warn-fg bg-zk-surface" : state === "done" ? "border-zk-ok-fg bg-zk-ok-fg" : "border-zk-border bg-zk-surface";
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0">
      {/* The line down to the step before it: green once this step is reached. */}
      {last ? null : <span aria-hidden="true" className={`absolute left-[8px] top-[18px] bottom-0 w-[2px] ${state === "todo" ? "bg-zk-border" : "bg-zk-ok-fg/40"}`} />}
      <span aria-hidden="true" className={`relative mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${ring}`}>
        {state === "done" ? (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>
        ) : state === "now" ? (
          <span className="h-2 w-2 rounded-full bg-zk-ok-fg" />
        ) : state === "warn" || state === "owed" ? (
          <span className="h-2 w-2 rounded-full bg-zk-warn-fg" />
        ) : null}
      </span>
      <span className="min-w-0">
        <span className={`block text-[13px] leading-5 ${state === "todo" ? "font-medium text-zk-muted" : state === "owed" ? "font-semibold text-zk-warn-fg" : "font-semibold text-zk-text"}`}>
          {label}
          {state === "now" ? <span className="font-semibold text-zk-ok-fg"> (now)</span> : state === "warn" ? <span className="font-semibold text-zk-warn-fg"> (sent back)</span> : null}
        </span>
        {caption ? <span className="block text-[12px] leading-4 text-zk-muted">{caption}</span> : null}
        {details ? (
          <details className="group mt-0.5">
            <summary className="cursor-pointer list-none text-[12px] leading-4 text-zk-accent hover:underline [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Show Jev&apos;s judgement</span>
              <span className="hidden group-open:inline">Hide Jev&apos;s judgement</span>
            </summary>
            <div className="mt-1">{details}</div>
          </details>
        ) : null}
      </span>
    </li>
  );
}

/** Jev's judgement in plain words (#1636), under the Requires confirmation step. */
export function JevJudgementDetails({ view }: { view: JevJudgementView }) {
  return (
    <div data-testid="jev-judgement" className="text-[12px] leading-4 text-zk-muted">
      <p className="m-0 text-zk-text">{view.headline}</p>
      {view.probabilities.length > 1 ? (
        <ul className="m-0 mt-1 list-none p-0">
          {view.probabilities.map((entry) => (
            <li key={entry.choice}>
              {entry.choice}: {entry.percent}
            </li>
          ))}
        </ul>
      ) : null}
      {view.model ? <p className="m-0 mt-1">Model: {view.model}</p> : null}
    </div>
  );
}
