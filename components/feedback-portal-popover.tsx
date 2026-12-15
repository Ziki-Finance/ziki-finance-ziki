"use client";

import { useState } from "react";
import Link from "next/link";
import { PopoverDialog } from "@/components/ui/popover";
import { copyText } from "@/lib/clipboard";
import { publicOrgFeedbackPath } from "@/lib/public-project-paths";

export function FeedbackPortalPopover({
  orgSlug,
  projectName,
  iconOnly = false,
}: {
  orgSlug: string;
  projectSlug: string;
  projectName: string;
  /** A square icon button, for the row of icons beside a project's tabs. */
  iconOnly?: boolean;
}) {
  // Whether the panel is open, for the trigger's look.
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const portalPath = publicOrgFeedbackPath(orgSlug);
  const displayUrl = `ziki.dev${portalPath}`;

  async function handleCopy() {
    const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://ziki.dev";
    const fullUrl = `${origin}${portalPath}`;
    const ok = await copyText(fullUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <PopoverDialog
      label="Feedback portal"
      title={iconOnly ? "Feedback portal" : undefined}
      isOpen={open}
      onOpenChange={setOpen}
      panelClassName="w-80 p-5 sm:w-96"
      triggerClassName={
        iconOnly
          ? `relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border bg-zk-surface transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue ${
              open ? "border-electric-blue-strong text-electric-blue-strong" : "border-zk-border text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
            }`
          : // #1075: a quiet ghost button, so it sits beside the project's other links without drawing the eye.
            `inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-zk-accent ${
              open ? "bg-zk-chip text-zk-text" : "text-zk-muted hover:bg-zk-chip hover:text-zk-text"
            }`
      }
      trigger={
        iconOnly ? (
          /* A speech bubble with a plus: feedback coming in. */
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            <path d="M12 7v6M9 10h6" />
          </svg>
        ) : (
          <>
            {/* A speech bubble: feedback. */}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            Feedback
          </>
        )
      }
    >
      {(close) => (
        <>
          <h3 className="text-base font-bold text-zk-text">Project feedback portal</h3>
          <p className="mt-1 text-xs text-zk-text2">
            Share this portal for {projectName} and other projects with customers and testers.
          </p>

          <div className="mt-3 flex items-center gap-2 rounded-xl border border-zk-border bg-zk-card px-3 py-2 text-xs text-zk-text">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-zk-muted"
              aria-hidden="true"
            >
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span className="truncate font-medium">{displayUrl}</span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-electric-blue-strong px-3 py-2 text-xs font-semibold text-white transition hover:bg-zk-ink"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
              </svg>
              {copied ? "Copied link" : "Copy link"}
            </button>

            <Link
              href={portalPath}
              onClick={close}
              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-xs font-semibold text-zk-text transition hover:bg-zk-chip"
            >
              Open portal <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </>
      )}
    </PopoverDialog>
  );
}
