import type { ReactNode } from "react";

export type ProgressEventTone = "bad" | "warn" | "ok" | "muted";

const RING: Record<ProgressEventTone, string> = {
  bad: "border-zk-bad-fg",
  warn: "border-zk-warn-fg",
  ok: "border-zk-ok-fg",
  muted: "border-zk-border",
};
const DOT: Record<ProgressEventTone, string> = {
  bad: "bg-zk-bad-fg",
  warn: "bg-zk-warn-fg",
  ok: "bg-zk-ok-fg",
  muted: "bg-zk-muted",
};
const LABEL: Record<ProgressEventTone, string> = {
  bad: "text-zk-bad-fg",
  warn: "text-zk-warn-fg",
  ok: "text-zk-ok-fg",
  muted: "text-zk-text",
};

/**
 * Something that happened at the issue's current step, as a step of its own in the Status progress
 * (#status-progress): a coloured circle, a one-line label and caption, and the rest behind a click. `footer` stays in
 * view (the buttons that move the issue).
 */
export function ProgressEvent({
  tone,
  label,
  caption,
  children,
  footer,
  testId,
  ariaLabel,
  dataState,
}: {
  tone: ProgressEventTone;
  label: ReactNode;
  caption?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  testId?: string;
  ariaLabel: string;
  dataState?: string;
}) {
  return (
    <li aria-label={ariaLabel} data-testid={testId} data-state={dataState} className="relative flex gap-3 pb-3">
      {/* The line down to the step before it. */}
      <span aria-hidden="true" className="absolute left-[8px] top-[18px] bottom-0 w-[2px] bg-zk-ok-fg/40" />
      <span aria-hidden="true" className={`relative mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 bg-zk-surface ${RING[tone]}`}>
        <span className={`h-2 w-2 rounded-full ${DOT[tone]}`} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {children ? (
          <details className="group">
            <summary className="cursor-pointer list-none marker:hidden [&::-webkit-details-marker]:hidden">
              <span className={`flex items-center gap-1 text-[13px] font-semibold leading-5 ${LABEL[tone]}`}>
                {label}
                <span aria-hidden="true" className="inline-block text-zk-muted transition-transform group-open:rotate-90">›</span>
              </span>
              {caption ? <span className="block text-[12px] leading-4 text-zk-muted">{caption}</span> : null}
            </summary>
            <div className="mt-2 flex flex-col gap-2">{children}</div>
          </details>
        ) : (
          <span>
            <span className={`block text-[13px] font-semibold leading-5 ${LABEL[tone]}`}>{label}</span>
            {caption ? <span className="block text-[12px] leading-4 text-zk-muted">{caption}</span> : null}
          </span>
        )}
        {footer}
      </div>
    </li>
  );
}
