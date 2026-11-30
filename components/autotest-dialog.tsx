"use client";

import { useRef, useState } from "react";
import { TOOL_BUTTON } from "@/lib/ui-style";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/**
 * Autotest, beside the New Tickets & Features filter: a button that opens a dialog with one switch, "agents test the
 * app on their own and file what they find". The interface only for now: the switch isn't saved and nothing runs yet.
 */
export function AutotestButton() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [enabled, setEnabled] = useState(false);

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className={`${TOOL_BUTTON} ${focus}`}>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" /><path d="M7.5 15h9" /></svg>
        Autotest
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="autotest-title"
        className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
      >
        <div className="relative p-5 sm:p-6">
          <button
            type="button"
            aria-label="Close"
            onClick={() => dialogRef.current?.close()}
            className={`absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zk-muted hover:bg-zk-chip hover:text-zk-text ${focus}`}
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
          <h2 id="autotest-title" className="m-0 pr-10 text-[17px] font-semibold">Autotest</h2>
          <p className="m-0 mt-1.5 text-[14px] leading-relaxed text-zk-text2">
            Agents test your app on their own, the way a person would, and file what they find as Fixes and Features for you to approve.
          </p>

          <div className="mt-5 flex items-center justify-between gap-4 rounded-xl border border-zk-border px-4 py-3.5">
            <div className="min-w-0">
              <p id="autotest-switch-label" className="m-0 text-[14px] font-medium">Agents autotest the app</p>
              <p className="m-0 mt-0.5 text-[12.5px] text-zk-muted">They go through the app regularly and file the issues they find.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-labelledby="autotest-switch-label"
              onClick={() => setEnabled(!enabled)}
              className={`relative h-7 w-[46px] shrink-0 rounded-full border-0 p-0 transition-colors ${focus} ${enabled ? "bg-electric-blue-strong" : "bg-zk-chip"}`}
            >
              <span className={`pointer-events-none absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow-none transition-[left] motion-reduce:transition-none ${enabled ? "left-[21px]" : "left-[3px]"}`} />
            </button>
          </div>

          <p className="m-0 mt-3 text-[12.5px] text-zk-muted">Coming soon: this setting isn&apos;t saved yet, and agents don&apos;t autotest yet.</p>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className={`inline-flex h-9 items-center rounded-control bg-zk-text px-4 text-[13.5px] font-semibold text-zk-surface hover:opacity-90 ${focus}`}
            >
              Done
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
