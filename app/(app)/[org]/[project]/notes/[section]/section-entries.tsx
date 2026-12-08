"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RichText } from "@/components/rich-text";
import { addEntryAction, commentEntryAction, removeEntryAction } from "../actions";

export type EntryView = {
  id: string;
  body: string;
  authorName: string;
  agentId: string | null;
  canChange: boolean;
  createdAt: string;
  comments: { id: string; body: string; authorName: string; agentId: string | null; createdAt: string }[];
};

const BUTTON = "inline-flex min-h-9 items-center justify-center rounded-lg border border-zk-border px-3 text-sm font-semibold hover:bg-zk-chip disabled:opacity-50";
const FIELD = "w-full rounded-lg border border-zk-border bg-zk-bg px-3 py-2 text-sm text-zk-text";

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** A section's entries, with Remove on the ones you may change, a comment box on each, and a box to add one. */
export function SectionEntries({ projectId, sectionKey, entries }: { projectId: string; sectionKey: string; entries: EntryView[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [commentFor, setCommentFor] = useState<string | null>(null);
  const [comment, setComment] = useState("");

  const run = (action: () => Promise<{ error?: string }>, done?: () => void) => start(async () => {
    setError(null);
    const result = await action();
    if (result.error) { setError(result.error); return; }
    done?.();
    router.refresh();
  });

  return (
    <div className="mt-4 flex flex-col gap-3">
      {entries.length === 0 ? <p className="m-0 text-sm text-zk-muted">Nothing here yet.</p> : null}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {entries.map((entry) => (
          <li key={entry.id} className="rounded-xl border border-zk-border px-4 py-3">
            <RichText content={entry.body} className="text-sm text-zk-text" />
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-zk-muted">
              <span>{entry.authorName}{entry.agentId ? " (agent)" : ""} · {when(entry.createdAt)}</span>
              {entry.canChange ? (
                <button type="button" disabled={pending} className="font-semibold text-zk-accent hover:underline" onClick={() => run(() => removeEntryAction(projectId, entry.id))}>
                  Remove
                </button>
              ) : null}
              <button type="button" className="font-semibold text-zk-accent hover:underline" onClick={() => { setCommentFor(commentFor === entry.id ? null : entry.id); setComment(""); }}>
                Comment
              </button>
            </div>
            {entry.comments.length ? (
              <ul className="m-0 mt-2 flex list-none flex-col gap-2 border-l-2 border-zk-border pl-3">
                {entry.comments.map((c) => (
                  <li key={c.id} className="text-sm text-zk-text2">
                    <RichText content={c.body} className="text-sm" />
                    <span className="text-xs text-zk-muted">{c.authorName}{c.agentId ? " (agent)" : ""} · {when(c.createdAt)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {commentFor === entry.id ? (
              <div className="mt-2 flex flex-col gap-2">
                <textarea aria-label="Comment" rows={2} className={FIELD} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="What's wrong or missing in this entry?" />
                <div><button type="button" disabled={pending || !comment.trim()} className={BUTTON} onClick={() => run(() => commentEntryAction(projectId, entry.id, comment), () => { setCommentFor(null); setComment(""); })}>Post comment</button></div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <textarea aria-label="Add to this section" rows={3} className={FIELD} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add a piece of information" />
        <div><button type="button" disabled={pending || !draft.trim()} className={BUTTON} onClick={() => run(() => addEntryAction(projectId, sectionKey, draft), () => setDraft(""))}>Add</button></div>
      </div>
      {error ? <p role="alert" className="m-0 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
