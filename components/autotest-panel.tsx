"use client";

import { useState } from "react";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/**
 * The Autotest tab, beside Work Feed, Human Review and Live: one switch, "agents test the app on their own and file
 * what they find". The interface only for now: the switch isn't saved and nothing runs yet.
 */
export function AutotestPanel() {
  const [enabled, setEnabled] = useState(false);

  return (
    <div>
      <h2 className="m-0 text-[17px] font-semibold text-zk-text">Autotest</h2>
      <p className="m-0 mt-1.5 max-w-[40rem] text-[14px] leading-relaxed text-zk-text2">
        Agents test your app on their own, the way a person would, and file what they find as Fixes and Features for you to approve.
      </p>

      <div className="mt-5 flex max-w-[40rem] items-center justify-between gap-4 rounded-xl border border-zk-border px-4 py-3.5">
        <div className="min-w-0">
          <p id="autotest-switch-label" className="m-0 text-[14px] font-medium text-zk-text">Agents autotest the app</p>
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
    </div>
  );
}
