"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { processAssetAsTaskAction } from "@/app/(app)/[org]/marketing/actions";
import type { ProjectRef } from "@/lib/project-paths";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/**
 * "Process as task" (#asset-as-task), for an asset that is really a task: asked to confirm, Ziki's LLM files it as a
 * task on the asset it belongs to, moves any work on it there, removes this asset and opens that one.
 */
export function AssetAsTask({ slug, assetId, assetName, disabled }: { slug: ProjectRef; assetId: string; assetName: string; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<{ text: string; quotaHref?: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function run() {
    setError(null);
    startTransition(async () => {
      try {
        // On success the action opens the asset the task went to.
        const result = await processAssetAsTaskAction(slug, assetId);
        setError({ text: result.error, quotaHref: result.quota?.upgradeHref });
      } catch (thrown) {
        unstable_rethrow(thrown);
        setError({ text: "Could not do that. Try again." });
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {asking ? (
        <div className="flex flex-wrap items-center justify-end gap-2 text-[12.5px] text-zk-text2">
          <span>File {assetName} as a task on the asset it belongs to, and remove this asset?</span>
          <button type="button" onClick={run} disabled={pending} className={`inline-flex items-center gap-1.5 rounded-lg bg-zk-text px-3 py-1.5 text-[12.5px] font-semibold text-zk-surface disabled:opacity-50 ${focus}`}>
            {pending ? <span aria-hidden="true" className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
            {pending ? "Working…" : "Yes, make it a task"}
          </button>
          <button type="button" onClick={() => setAsking(false)} disabled={pending} className={`rounded-lg px-2 py-1.5 text-[12.5px] font-medium text-zk-text2 hover:bg-zk-chip disabled:opacity-50 ${focus}`}>Cancel</button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAsking(true)}
          disabled={disabled}
          title="This is a task, not an asset: file it on the asset it belongs to"
          className={`inline-flex items-center gap-1.5 rounded-lg border border-zk-border px-2.5 py-1 text-[12.5px] font-medium text-zk-text2 transition hover:bg-zk-chip hover:text-zk-text disabled:opacity-50 ${focus}`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3.5 w-3.5"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="m8 12 3 3 5-6" /></svg>
          Process as task
        </button>
      )}
      {error ? (
        <p role="alert" className="m-0 max-w-md text-right text-[12.5px] text-zk-bad-fg">
          {error.text}
          {error.quotaHref ? <> <Link href={error.quotaHref} className={`font-semibold text-zk-accent hover:underline ${focus}`}>See plans</Link></> : null}
        </p>
      ) : null}
    </div>
  );
}
