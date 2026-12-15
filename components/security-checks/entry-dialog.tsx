"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { SecurityChat } from "./security-chat";

/**
 * "Add asset" (#security-checks, part 1). The box is only needed now and
 * then, so it waits behind a button and opens in a pop-up, like "Add idea".
 */
export function CheckSiteButton({ id = "security-target", variant = "primary" }: { id?: string; variant?: "primary" | "large" | "inline" }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          variant === "inline"
            ? // Like Add Idea at the top of a project's list.
              "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zk-border bg-zk-surface px-2.5 text-[13px] font-semibold text-zk-text hover:bg-zk-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue"
            : `inline-flex shrink-0 items-center gap-2 rounded-control bg-electric-blue-strong font-semibold text-white transition hover:bg-zk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue focus-visible:ring-offset-2 ${
                variant === "large" ? "h-12 px-6 text-base" : "h-10 px-5 text-sm"
              }`
        }
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Add asset
      </button>
      <Modal
        isOpen={open}
        onOpenChange={setOpen}
        title="Add asset"
        hideTitle
        className="w-[min(620px,calc(100%-32px))]! rounded-2xl! p-0! shadow-none!"
      >
        <div className="flex flex-col gap-5 p-6">
          <div className="flex items-center justify-between border-b border-zk-divider pb-4">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zk-tint text-zk-accent">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M12 3v18M3 12h18" /></svg>
              </span>
              <h2 className="m-0 text-base font-bold text-zk-text">Add asset</h2>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setOpen(false)}
              className="rounded-full p-1.5 text-zk-muted hover:bg-zk-chip hover:text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <SecurityChat id={id} focusOnOpen />
          <p className="m-0 border-t border-zk-divider pt-4 text-xs text-zk-muted">
            Next, you show it&apos;s yours. Agents only look: they never log in as you or change anything.
          </p>
        </div>
      </Modal>
    </>
  );
}
