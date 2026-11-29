import Link from "next/link";

/**
 * A Work Feed section's statuses in full (#work-feed-sections), centred under its breadcrumbs: a circle per status on
 * one connecting line, its name and count under it. Click a status to see only it (its circle fills in), again to see
 * the whole section.
 */
export type StatusStep = {
  label: string;
  count: number;
  href: string;
  selected: boolean;
  /** Not a step of the progression (Merged broken): shown on its own at the far right, off the line. */
  apart?: boolean;
};

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

export function StatusStepper({ steps, label = "Filter by status" }: { steps: StatusStep[]; label?: string }) {
  const line = steps.filter((step) => !step.apart);
  const apart = steps.filter((step) => step.apart);
  return (
    <nav aria-label={label} className="relative flex flex-wrap items-start justify-center gap-y-3">
      <ol className="flex items-start">
        {line.map((step, index) => (
          <li key={step.label} className="relative flex w-32 flex-col items-center max-sm:w-24">
            {/* The line to the next status, from this circle's centre to the next one's. */}
            {index < line.length - 1 ? (
              <span aria-hidden="true" className="absolute left-1/2 top-[9px] h-px w-full bg-zk-border" />
            ) : null}
            <StepLink step={step} />
          </li>
        ))}
      </ol>
      {/* Off the progression: at the far right on a wide screen, under the line on a phone. */}
      {apart.length > 0 ? (
        <ol className="flex items-start sm:absolute sm:right-0 sm:top-0 sm:border-l sm:border-zk-border sm:pl-2">
          {apart.map((step) => (
            <li key={step.label} className="flex w-28 flex-col items-center">
              <StepLink step={step} />
            </li>
          ))}
        </ol>
      ) : null}
    </nav>
  );
}

function StepLink({ step }: { step: StatusStep }) {
  return (
    <Link
      href={step.href}
      aria-current={step.selected ? "true" : undefined}
      className={`group relative flex flex-col items-center gap-1.5 rounded-md px-1 ${focus}`}
    >
      <span
        aria-hidden="true"
        className={`flex h-[19px] w-[19px] items-center justify-center rounded-full border-2 bg-zk-surface transition ${
          step.selected ? "border-electric-blue-strong" : "border-zk-border group-hover:border-electric-blue-strong/50"
        }`}
      >
        {step.selected ? <span className="h-[9px] w-[9px] rounded-full bg-electric-blue-strong" /> : null}
      </span>
      <span className={`text-center text-[12px] leading-tight ${step.selected ? "font-semibold text-zk-text" : "font-medium text-zk-text2 group-hover:text-zk-text"}`}>
        {step.label}
      </span>
      <span className="text-[11px] tabular-nums leading-none text-zk-muted">{step.count}</span>
    </Link>
  );
}
