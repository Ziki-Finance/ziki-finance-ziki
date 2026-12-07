"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addLineCommentAction,
  loadPullRequestFilesAction,
  replyLineCommentAction,
  resolveLineCommentAction,
  type PullRequestFile,
} from "@/app/actions/line-comments";
import type { LineCommentView } from "@/lib/line-comments";

const STATUS_LABEL: Record<LineCommentView["status"], string> = { open: "Open", addressed: "Addressed", resolved: "Resolved" };
const STATUS_TONE: Record<LineCommentView["status"], string> = {
  open: "bg-zk-warn-bg text-zk-warn-fg",
  addressed: "bg-zk-tint text-zk-accent",
  resolved: "bg-zk-ok-bg text-zk-ok-fg",
};

/**
 * Feedback on exact lines of the issue's pull request (#694). The changed files load from GitHub when the panel is
 * opened; a click on a line's + leaves a comment there. The agent working on the issue sees each one with its file and
 * line, replies, and marks it addressed with a commit; it stays open here until a person confirms it.
 */
export function PullRequestLineComments({ issueId, comments, canComment }: { issueId: string; comments: LineCommentView[]; canComment: boolean }) {
  const router = useRouter();
  const [files, setFiles] = useState<PullRequestFile[] | null>(null);
  const [headSha, setHeadSha] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ path: string; line: number } | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const open = comments.filter((comment) => comment.status !== "resolved").length;

  function load() {
    if (files || pending) return;
    startTransition(async () => {
      const result = await loadPullRequestFilesAction(issueId);
      if (result.error || !result.files) setLoadError(result.error ?? "Couldn't read the changed files.");
      else {
        setFiles(result.files);
        setHeadSha(result.headSha ?? null);
      }
    });
  }

  function act(action: () => Promise<{ error?: string }>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        setError(result.error);
        return;
      }
      after?.();
      router.refresh();
    });
  }

  const thread = (comment: LineCommentView) => <LineCommentThread key={comment.id} issueId={issueId} comment={comment} canComment={canComment} act={act} pending={pending} />;
  const byLine = (path: string, line: number) => comments.filter((comment) => comment.path === path && comment.line === line);

  return (
    <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6" aria-label="Feedback on lines of the pull request" data-testid="line-comments">
      <details onToggle={(event) => (event.currentTarget.open ? load() : undefined)}>
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Changed files and line feedback</h2>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${open ? "bg-zk-warn-bg text-zk-warn-fg" : "bg-zk-chip text-zk-text2"}`}>
            {open ? `${open} line ${open === 1 ? "comment" : "comments"} open` : comments.length ? "All line comments resolved" : "No line comments"}
          </span>
        </summary>
        <div className="mt-4 flex flex-col gap-4">
          {pending && !files && !loadError ? <p className="m-0 text-sm text-zk-muted">Reading the changed files…</p> : null}
          {loadError ? <p className="m-0 text-sm text-zk-muted">{loadError}</p> : null}
          {files?.map((file) => (
            <details key={file.path} className="rounded-xl border border-zk-border" open={comments.some((comment) => comment.path === file.path)}>
              <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 font-mono text-[12px] text-zk-text">
                <span className="min-w-0 flex-1 truncate">{file.path}</span>
                <span className="text-zk-ok-fg">+{file.additions}</span>
                <span className="text-zk-bad-fg">−{file.deletions}</span>
              </summary>
              {file.tooLarge ? <p className="m-0 px-3 py-2 text-xs text-zk-muted">This file&apos;s change is too large to show here; open it on GitHub.</p> : null}
              <table className="w-full border-collapse font-mono text-[12px]">
                <tbody>
                  {file.lines.map((line, index) => (
                    <Fragment key={index}>
                      <tr className={line.kind === "add" ? "bg-zk-ok-bg" : line.kind === "del" ? "bg-zk-bad-bg" : line.kind === "hunk" ? "bg-zk-chip text-zk-muted" : ""}>
                        <td className="w-8 select-none px-1 text-right align-top text-zk-muted">
                          {canComment && line.newLine !== null ? (
                            <button
                              type="button"
                              onClick={() => {
                                setComposer({ path: file.path, line: line.newLine! });
                                setDraft("");
                              }}
                              aria-label={`Comment on line ${line.newLine} of ${file.path}`}
                              className="rounded px-1 text-zk-accent hover:bg-zk-tint"
                            >
                              +
                            </button>
                          ) : null}
                        </td>
                        <td className="w-10 select-none px-1 text-right align-top text-zk-muted">{line.newLine ?? ""}</td>
                        <td className="whitespace-pre-wrap break-all px-2 text-zk-text">{line.kind === "hunk" ? line.text : `${line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}${line.text}`}</td>
                      </tr>
                      {line.newLine !== null && (byLine(file.path, line.newLine).length || (composer?.path === file.path && composer.line === line.newLine)) ? (
                        <tr>
                          <td colSpan={3} className="px-3 py-2 font-sans">
                            <div className="flex flex-col gap-2">
                              {byLine(file.path, line.newLine).map(thread)}
                              {composer?.path === file.path && composer.line === line.newLine ? (
                                <form
                                  className="flex flex-col gap-2"
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    if (!draft.trim()) return;
                                    act(() => addLineCommentAction(issueId, file.path, composer.line, draft.trim(), headSha), () => setComposer(null));
                                  }}
                                >
                                  <textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={3} aria-label={`Feedback on line ${composer.line} of ${file.path}`}
                                    placeholder="What should change on this line?" className="w-full rounded-lg border border-zk-border bg-zk-surface px-2 py-1.5 text-sm text-zk-text focus:border-electric-blue-strong focus:outline-none" />
                                  <div className="flex gap-2">
                                    <button type="submit" disabled={pending || !draft.trim()} className="rounded-lg bg-electric-blue-strong px-3 py-1 text-[13px] font-semibold text-white disabled:opacity-50">Comment</button>
                                    <button type="button" onClick={() => setComposer(null)} className="rounded-lg border border-zk-border px-3 py-1 text-[13px] text-zk-text2">Cancel</button>
                                  </div>
                                </form>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </details>
          ))}
          {/* Comments whose line isn't in the files shown (the pull request moved on, or GitHub couldn't be read). */}
          {(files ? comments.filter((comment) => !files.some((file) => file.path === comment.path && file.lines.some((line) => line.newLine === comment.line))) : comments).map((comment) => (
            <div key={comment.id} className="flex flex-col gap-1">
              <span className="font-mono text-[12px] text-zk-muted">{comment.path}:{comment.line}</span>
              {thread(comment)}
            </div>
          ))}
          {error ? <p role="alert" className="m-0 text-xs text-zk-bad-fg">{error}</p> : null}
        </div>
      </details>
    </section>
  );
}

function LineCommentThread({ issueId, comment, canComment, act, pending }: {
  issueId: string;
  comment: LineCommentView;
  canComment: boolean;
  act: (action: () => Promise<{ error?: string }>, after?: () => void) => void;
  pending: boolean;
}) {
  const [reply, setReply] = useState("");
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-zk-border bg-zk-surface p-3" data-testid="line-comment">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-zk-text">{comment.author}</span>
        <span className={`rounded-full px-1.5 py-px text-[11px] font-bold ${STATUS_TONE[comment.status]}`}>{STATUS_LABEL[comment.status]}</span>
        {comment.addressedSha ? <span className="font-mono text-zk-muted">in {comment.addressedSha.slice(0, 7)}</span> : null}
      </div>
      <p className="m-0 whitespace-pre-wrap text-sm text-zk-text">{comment.body}</p>
      {comment.replies.map((r) => (
        <p key={r.id} className="m-0 ml-3 whitespace-pre-wrap border-l-2 border-zk-border pl-2 text-sm text-zk-text2">
          <span className="font-semibold text-zk-text">{r.author}{r.agent ? " (agent)" : ""}:</span> {r.body}
        </p>
      ))}
      {canComment ? (
        <div className="flex flex-wrap items-center gap-2">
          <input value={reply} onChange={(event) => setReply(event.target.value)} aria-label="Reply" placeholder="Reply"
            className="h-8 min-w-0 flex-1 rounded-lg border border-zk-border bg-zk-surface px-2 text-[13px] text-zk-text focus:border-electric-blue-strong focus:outline-none" />
          <button type="button" disabled={pending || !reply.trim()} onClick={() => act(() => replyLineCommentAction(issueId, comment.id, reply.trim()), () => setReply(""))}
            className="rounded-lg border border-zk-border px-2.5 py-1 text-[13px] text-zk-text2 disabled:opacity-50">Reply</button>
          <button type="button" disabled={pending} onClick={() => act(() => resolveLineCommentAction(issueId, comment.id, comment.status !== "resolved"))}
            className="rounded-lg border border-zk-border px-2.5 py-1 text-[13px] text-zk-text2 disabled:opacity-50">
            {comment.status === "resolved" ? "Open it again" : "Confirm it's resolved"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
