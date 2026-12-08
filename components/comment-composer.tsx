"use client";

import { useId, useState, useTransition } from "react";
import { addCommentAction } from "@/app/actions/issues";
import { COMMENT_MAX_CHARS } from "@/lib/validations/issue";
import { AttachmentPicker } from "@/components/attachment-picker";

/**
 * A comment on the ticket itself (lib/comment-placement.ts says which stages take these; the rest take their entries).
 * A comment can carry files and voice notes (#audio-attachments).
 */
export function CommentComposer({ bugId }: { bugId: string }) {
  const id = useId();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  // Remounting the picker clears it once the comment is posted.
  const [pickerKey, setPickerKey] = useState(0);
  const [pending, startTransition] = useTransition();

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (uploading) return setError("Wait for the upload to finish.");
    if (!body.trim() && attachmentIds.length === 0) return setError("Write a comment first.");
    const data = new FormData();
    // A voice note or file on its own still needs a line of text to post.
    data.set("body", body.trim() ? body : "See the attached file.");
    data.set("attachmentIds", attachmentIds.join(","));
    startTransition(async () => {
      const result = await addCommentAction(bugId, data);
      if (result.error) {
        setError(result.error);
        return;
      }
      setBody("");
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
      <AttachmentPicker key={pickerKey} name="attachmentIdsPicker" onChange={setAttachmentIds} onUploadingChange={setUploading} disabled={pending} />
      <div className="flex items-center justify-end gap-3">
        <button
          type="submit"
          disabled={pending || uploading}
          className="inline-flex h-9 shrink-0 items-center rounded-full bg-zk-chip px-4 text-[13px] font-bold text-zk-text2 transition hover:bg-zk-border hover:text-zk-text disabled:opacity-50"
        >
          {pending ? "Posting…" : "Comment"}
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
