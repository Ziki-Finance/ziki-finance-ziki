"use client";

import { useRouter } from "next/navigation";

/** Back to where you came from (#1723): the page before this one, or home when this was the first page you opened. */
export function BackButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
      aria-label="Back"
      title="Back"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zk-border bg-zk-surface text-zk-text2 shadow-sm transition hover:bg-zk-chip hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m15 18-6-6 6-6" />
      </svg>
    </button>
  );
}
