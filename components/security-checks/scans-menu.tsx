"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { WorkspaceCheckRow } from "@/lib/security-checks/entry";
import { KindIcon } from "./entry-box";
import { whereItIs } from "./scan-list";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/** A scanned address as it reads: no scheme, no `www.`, no trailing slash. */
function shortValue(value: string): string {
  return value.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

/**
 * Security's scans (#security-track), in the security task list's top row as Marketing's assets are: a radar icon that
 * opens your scans, each opening its page, and the way to the findings, the activity and every scan.
 */
export function ScansMenu({ checks }: { checks: WorkspaceCheckRow[] }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const footLink = `block rounded-lg px-3 py-2 text-[13px] font-medium text-zk-text2 transition hover:bg-zk-chip hover:text-zk-text ${focus}`;
  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Scans, ${checks.length}`}
        title="Scans"
        className={`relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border bg-zk-surface transition ${focus} ${
          open ? "border-electric-blue-strong text-electric-blue-strong" : "border-zk-border text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
        }`}
      >
        {/* A shield with a tick: what has been checked. */}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      </button>

      {open ? (
        <div role="menu" aria-label="Scans" className="absolute right-0 z-30 mt-2 max-h-[70vh] w-80 overflow-y-auto rounded-xl border border-zk-border bg-zk-surface p-1.5 shadow-none">
          <p className="m-0 px-3 pb-1 pt-2 text-[12px] font-semibold text-zk-text2">
            Your scans <span className="ml-1 font-medium tabular-nums text-zk-muted">{checks.length}</span>
          </p>
          {checks.length === 0 ? (
            <p className="m-0 px-3 py-3 text-[13px] text-zk-muted">Nothing scanned yet. Paste a website, server or repo in the box above.</p>
          ) : (
            checks.map((check) => (
              <Link
                key={check.id}
                role="menuitem"
                href={`/security/checks/${check.id}`}
                onClick={() => setOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 transition hover:bg-zk-chip ${focus}`}
              >
                <span className="shrink-0 text-zk-text2"><KindIcon kind={check.kind} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-zk-text">{shortValue(check.value)}</span>
                  <span className="block truncate text-[12px] text-zk-muted">{whereItIs(check)}</span>
                </span>
              </Link>
            ))
          )}
          <div className="mt-1 border-t border-zk-divider pt-1">
            <Link role="menuitem" href="/security?view=scans" onClick={() => setOpen(false)} className={footLink}>Every scan</Link>
            <Link role="menuitem" href="/security?view=findings" onClick={() => setOpen(false)} className={footLink}>Findings</Link>
            <Link role="menuitem" href="/security/activity" onClick={() => setOpen(false)} className={footLink}>Activity</Link>
            <Link role="menuitem" href="/security/work" onClick={() => setOpen(false)} className={footLink}>Your agents&apos; checks</Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
