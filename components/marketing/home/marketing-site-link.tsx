"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { saveMarketingSiteAction, type MarketingSiteResult } from "@/app/(app)/[org]/marketing/actions";
import type { ProjectRef } from "@/lib/project-paths";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/** An address as it reads: no scheme, no `www.`, no trailing slash. */
function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

const globe = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 0 20M12 2a15.3 15.3 0 0 0 0 20" />
  </svg>
);

/**
 * Marketing's top card (#app-card): the website being marketed (#marketing-url), with a pencil that edits it in
 * place, the same as the site address on Your App's card.
 */
export function MarketingSiteLink({ slug, siteUrl }: { slug: ProjectRef; siteUrl: string | null }) {
  const [result, action, pending] = useActionState<MarketingSiteResult | undefined, FormData>(saveMarketingSiteAction.bind(null, slug), undefined);
  // The save result the editor was opened after: a newer successful save closes it.
  const [openedAfter, setOpenedAfter] = useState<{ after: MarketingSiteResult | undefined } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const saved = openedAfter !== null && result !== openedAfter.after && Boolean(result?.ok) && !result?.error;
  const editing = openedAfter !== null && !saved;
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  if (editing) {
    return (
      <form action={action} className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-zk-muted">
        {globe}
        <input
          ref={inputRef}
          name="siteUrl"
          type="url"
          inputMode="url"
          aria-label="Edit the website to market"
          placeholder="https://example.com"
          defaultValue={siteUrl ?? ""}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpenedAfter(null);
          }}
          className="h-7 w-64 max-w-full rounded-md border border-zk-border bg-zk-surface px-2 text-[13px] text-zk-text"
        />
        <button type="submit" disabled={pending} className={`h-7 rounded-md bg-electric-blue-strong px-2.5 text-[12px] font-medium text-white disabled:opacity-60 ${focus}`}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpenedAfter(null)} className={`h-7 rounded-md px-2 text-[12px] font-medium text-zk-muted hover:text-zk-text ${focus}`}>
          Cancel
        </button>
        {result?.error ? <span role="alert" className="w-full text-[12px] text-red-600">{result.error}</span> : null}
      </form>
    );
  }
  return (
    <span className="mt-0.5 inline-flex min-w-0 items-center gap-1.5 text-[13px] text-zk-muted">
      {globe}
      {siteUrl ? (
        <a href={siteUrl} target="_blank" rel="noopener noreferrer" className="truncate hover:text-zk-accent hover:underline">{shortUrl(siteUrl)}</a>
      ) : (
        <span>No site yet</span>
      )}
      <button
        type="button"
        onClick={() => setOpenedAfter({ after: result })}
        aria-label="Edit the website to market"
        title="Edit the website to market"
        className={`-ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zk-muted transition hover:bg-zk-surface hover:text-zk-text ${focus}`}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </span>
  );
}
