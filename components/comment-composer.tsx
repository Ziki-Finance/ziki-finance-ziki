"use client";

import { useId, useState, useTransition } from "react";
import { addCommentAction } from "@/app/actions/issues";
import { addIdeaCommentAction } from "@/app/actions/idea-comments";
import { giveConfirmationAction } from "@/app/actions/confirmations";
import { COMMENT_MAX_CHARS } from "@/lib/validations/issue";
import { ENTRY_SUMMARY_MAX_CHARS } from "@/lib/agent-api/entry-fields";
import { AttachmentPicker } from "@/components/attachment-picker";

/** The comment's first two sentences, cut to the summary's length: a confirmation's summary. */
function summaryOf(body: string): string {
  const text = body.trim().replace(/\s+/g, " ");
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [text];
  const two = sentences.slice(0, 2).join("").trim();
  return two.length > ENTRY_SUMMARY_MAX_CHARS ? `${two.slice(0, ENTRY_SUMMARY_MAX_CHARS - 1).trimEnd()}…` : two;
}

/**
 * A comment on the issue itself. Only an Open issue takes these
 * (lib/comment-placement.ts); every other stage takes its entries. While the
 * issue still takes confirmations, a toggle beside the button posts the text
 * as your confirmation instead (#issue-confirmations): the text is the
 * description and its first sentences the summary. A comment can carry files
 * and voice notes (#audio-attachments); a confirmation carries text only.
 * With `ideaId` instead of `bugId` it comments on an idea (#idea-comments), which takes no confirmations.
 */
export function CommentComposer({ bugId, ideaId, canConfirm: canConfirmIssue = false }: { bugId?: string; ideaId?: string; canConfirm?: boolean }) {
  const canConfirm = canConfirmIssue && Boolean(bugId);
  const id = useId();
  const [body, setBody] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  // Remounting the picker clears it once the comment is posted.
  const [pickerKey, setPickerKey] = useState(0);
  const [pending, startTransition] = useTransition();

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const confirming = canConfirm && confirm;
    const files = confirming ? [] : attachmentIds;
    if (uploading) return setError("Wait for the upload to finish.");
    if (!body.trim() && files.length === 0) return setError("Write a comment first.");
    const data = new FormData();
    // A voice note or file on its own still needs a line of text to post.
    data.set("body", body.trim() ? body : "See the attached file.");
    data.set("attachmentIds", files.join(","));
    startTransition(async () => {
      // With the toggle on, the text is your confirmation: it shows among the comments, so it isn't posted twice.
      if (confirming) {
        const entry = new FormData();
        entry.set("verdict", "confirm");
        entry.set("summary", summaryOf(body));
        entry.set("description", body);
        const given = await giveConfirmationAction(bugId!, entry);
        if (given.error) {
          setError(given.error);
          return;
        }
      } else {
        const result = ideaId ? await addIdeaCommentAction(ideaId, data) : await addCommentAction(bugId!, data);
        if (result.error) {
          setError(result.error);
          return;
        }
      }
      setBody("");
      setConfirm(false);
      setAttachmentIds([]);
      setPickerKey((key) => key + 1);
    });
  };

  return (
    <form onSubmit={onSubmit} aria-label="Add a comment" className="mb-4 flex flex-col gap-2 print:hidden">
      <label htmlFor={`${id}-comment`} className="sr-only">
        Comment
      </label>
      <textarea
        id={`${id}-comment`}
        name="body"
        rows={3}
        maxLength={COMMENT_MAX_CHARS}
        value={body}
        placeholder="Add a comment"
        onChange={(event) => setBody(event.target.value)}
        className="min-w-0 flex-1 rounded-xl border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
      />
      {!(canConfirm && confirm) ? (
        <AttachmentPicker key={pickerKey} name="attachmentIdsPicker" onChange={setAttachmentIds} onUploadingChange={setUploading} disabled={pending} />
      ) : null}
      <div className="flex items-center justify-end gap-3">
        {canConfirm ? (
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-[13px] text-zk-text2">
            <input
              type="checkbox"
              role="switch"
              checked={confirm}
              onChange={(event) => setConfirm(event.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="relative h-5 w-9 shrink-0 rounded-full bg-zk-border transition after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-zk-surface after:shadow after:transition peer-checked:bg-zk-ok-fg peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-electric-blue-strong"
            />
            I confirm this issue
          </label>
        ) : null}
        <button
          type="submit"
          disabled={pending || uploading}
          className="inline-flex h-9 shrink-0 items-center rounded-full bg-zk-chip px-4 text-[13px] font-bold text-zk-text2 transition hover:bg-zk-border hover:text-zk-text disabled:opacity-50"
        >
          {pending ? "Posting…" : confirm && canConfirm ? "Confirm" : "Comment"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="m-0 text-xs font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </form>
  );
}
