"use client";

import { useId, useRef, useState } from "react";
import { ATTACHMENT_ACCEPT, ATTACHMENT_HELP, MAX_ATTACHMENTS_PER_ITEM, formatBytes, maxBytesForFile } from "@/lib/attachments";
import { VoiceRecorder } from "@/components/voice-recorder";

/**
 * Attach files to a ticket or a verification (#215), or record a voice note (#audio-attachments). The files stay in the
 * browser, in the form's own `files`, and are sent with it.
 */
export function AttachmentPicker({
  files,
  onChange,
  disabled = false,
}: {
  files: readonly File[];
  onChange: (files: File[]) => void;
  disabled?: boolean;
}) {
  const inputId = useId();
  const helpId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  function pick(picked: FileList | File[] | null) {
    if (!picked) return;
    const chosen = Array.from(picked);
    const large = chosen.filter((file) => file.size > maxBytesForFile(file));
    const fitting = chosen.filter((file) => file.size <= maxBytesForFile(file));
    const added = fitting.slice(0, Math.max(0, MAX_ATTACHMENTS_PER_ITEM - files.length));
    setError(
      [
        ...large.map((file) => `${file.name} is too large (max ${formatBytes(maxBytesForFile(file))}).`),
        ...(added.length < fitting.length ? [`At most ${MAX_ATTACHMENTS_PER_ITEM} files.`] : []),
      ].join(" ") || null,
    );
    if (added.length) onChange([...files, ...added]);
    if (inputRef.current) inputRef.current.value = "";
  }

  const full = files.length >= MAX_ATTACHMENTS_PER_ITEM;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label
          htmlFor={inputId}
          title={ATTACHMENT_HELP}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zk-border bg-zk-surface px-3 py-1.5 text-sm font-medium text-zk-text2 hover:bg-zk-chip has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-electric-blue-strong ${
            disabled || full ? "pointer-events-none opacity-50" : ""
          }`}
        >
          <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M15.62 4.38a2.75 2.75 0 0 0-3.89 0l-6.36 6.36a1.25 1.25 0 1 0 1.77 1.77l5.66-5.66a.75.75 0 1 1 1.06 1.06l-5.66 5.66a2.75 2.75 0 1 1-3.89-3.89l6.36-6.36a4.25 4.25 0 1 1 6.01 6.01l-6.36 6.37a.75.75 0 0 1-1.06-1.07l6.36-6.36a2.75 2.75 0 0 0 0-3.89Z"
              clipRule="evenodd"
            />
          </svg>
          Attach files
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT}
            aria-describedby={helpId}
            disabled={disabled || full}
            onChange={(event) => pick(event.target.files)}
            className="sr-only"
          />
        </label>
        <VoiceRecorder disabled={disabled || full} onRecorded={(file) => pick([file])} />
        {/* #1656: which files are allowed is read out with the picker and shown on hover, not printed under it. */}
        <span id={helpId} className="sr-only">
          {ATTACHMENT_HELP}
        </span>
      </div>
      {error ? <p role="alert" className="m-0 text-xs text-zk-bad-fg">{error}</p> : null}
      {files.length > 0 ? (
        <ul className="space-y-1" aria-live="polite">
          {files.map((file, index) => (
            <li
              key={`${index}-${file.name}-${file.size}`}
              className="flex items-center justify-between gap-3 rounded-xl border border-zk-border bg-zk-chip px-3 py-1.5 text-sm"
            >
              <span className="min-w-0 truncate text-zk-text">{file.name}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs">
                <span className="text-zk-muted">{formatBytes(file.size)}</span>
                <button
                  type="button"
                  onClick={() => onChange(files.filter((held) => held !== file))}
                  aria-label={`Remove ${file.name}`}
                  disabled={disabled}
                  className="rounded px-1 text-zk-muted hover:text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
