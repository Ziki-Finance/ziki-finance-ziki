"use client";

import { useCallback, useState, type MouseEvent } from "react";
import { BASE_PATH } from "@/lib/base-path";
import { attachmentKind, formatBytes } from "@/lib/attachments";
import { AttachmentPreview } from "@/components/attachment-preview";

export type AttachmentView = {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  transcript?: string | null;
  transcriptionStatus?: string | null;
};

const voiceStatus: Record<string, string> = {
  pending: "Transcribing…",
  failed: "Transcription failed after several attempts.",
  silent: "No speech detected.",
  unreadable: "This recording could not be read.",
  unavailable: "Transcription is unavailable.",
  budget_exhausted: "The daily AI allowance is used up.",
  withheld: "Transcript hidden because it may contain a credential.",
};

/** A plain left click opens the preview; ctrl/cmd/shift/alt or middle clicks keep the link's own new-tab behaviour. */
function plainClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * Attachments on an issue, idea or comment (#215): images inline, audio and video as players (#audio-attachments), other files
 * as links. A click opens the file in a preview over the page (#attachment-preview) instead of leaving it.
 */
export function AttachmentList({ attachments }: { attachments: AttachmentView[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  if (attachments.length === 0) return null;
  const href = (id: string) => `${BASE_PATH}/api/attachments/${id}`;
  const images = attachments.filter((a) => attachmentKind(a.contentType) === "image");
  const audio = attachments.filter((a) => attachmentKind(a.contentType) === "audio");
  const videos = attachments.filter((a) => attachmentKind(a.contentType) === "video");
  const files = attachments.filter((a) => !["image", "audio", "video"].includes(attachmentKind(a.contentType)));
  // The preview steps through them in the order they're shown.
  const ordered = [...images, ...videos, ...audio, ...files];
  const previews = ordered.map((a) => ({ ...a, url: href(a.id) }));
  const openOnClick = (id: string) => (event: MouseEvent) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    setOpen(ordered.findIndex((a) => a.id === id));
  };

  return (
    <div className="mt-3 space-y-2">
      {images.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {images.map((a) => (
            <li key={a.id}>
              <a
                href={href(a.id)}
                onClick={openOnClick(a.id)}
                target="_blank"
                rel="noopener"
                className="block overflow-hidden rounded-lg border border-zk-border bg-zk-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
                title={`${a.filename} (${formatBytes(a.size)})`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- served by our own auth-checked route */}
                <img
                  src={href(a.id)}
                  alt={a.filename}
                  loading="lazy"
                  className="h-28 w-auto max-w-[16rem] object-contain"
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {videos.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {videos.map((a) => (
            <li key={a.id} className="flex max-w-xl flex-col gap-1.5 rounded-lg border border-zk-border bg-zk-surface px-3 py-2">
              <a
                href={href(a.id)}
                onClick={openOnClick(a.id)}
                target="_blank"
                rel="noopener"
                className="truncate text-sm text-zk-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
              >
                {a.filename} <span className="text-xs text-zk-muted">{formatBytes(a.size)}</span>
              </a>
              {/* eslint-disable-next-line jsx-a11y/media-has-caption -- a person's own recording has no caption track to offer; the filename above labels it. */}
              <video controls preload="metadata" src={href(a.id)} className="max-h-96 w-full rounded" aria-label={`Play ${a.filename}`}>
                <a href={href(a.id)}>{a.filename}</a>
              </video>
            </li>
          ))}
        </ul>
      ) : null}
      {audio.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {audio.map((a) => (
            <li
              key={a.id}
              className="flex max-w-md flex-col gap-1.5 rounded-lg border border-zk-border bg-zk-surface px-3 py-2"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm text-zk-text">
                <span aria-hidden="true" className="rounded bg-zk-chip px-1.5 py-0.5 text-[11px] font-semibold text-zk-text2">
                  AUDIO
                </span>
                <a
                  href={href(a.id)}
                  onClick={openOnClick(a.id)}
                  target="_blank"
                  rel="noopener"
                  className="truncate hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
                >
                  {a.filename}
                </a>
                <span className="shrink-0 text-xs text-zk-muted">{formatBytes(a.size)}</span>
              </span>
              {/* eslint-disable-next-line jsx-a11y/media-has-caption -- a person's own voice note or audio file has no caption track to offer; the filename above labels it. */}
              <audio controls preload="metadata" src={href(a.id)} className="h-9 w-full" aria-label={`Play ${a.filename}`}>
                <a href={href(a.id)}>{a.filename}</a>
              </audio>
              {a.transcript ? (
                <details className="text-sm text-zk-text">
                  <summary className="cursor-pointer text-zk-text2">Transcript</summary>
                  <p className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-words">{a.transcript}</p>
                </details>
              ) : a.transcriptionStatus ? (
                <span className="text-xs text-zk-muted">{voiceStatus[a.transcriptionStatus]}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {files.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {files.map((a) => (
            <li key={a.id}>
              <a
                href={href(a.id)}
                onClick={openOnClick(a.id)}
                target="_blank"
                rel="noopener"
                className="inline-flex max-w-full items-center gap-2 rounded-lg border border-zk-border bg-zk-surface px-3 py-1.5 text-sm text-zk-text hover:bg-zk-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
              >
                <span aria-hidden="true" className="rounded bg-zk-chip px-1.5 py-0.5 text-[11px] font-semibold text-zk-text2">
                  {attachmentKind(a.contentType) === "pdf" ? "PDF" : "TXT"}
                </span>
                <span className="truncate">{a.filename}</span>
                <span className="shrink-0 text-xs text-zk-muted">{formatBytes(a.size)}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <AttachmentPreview attachments={previews} index={open} onIndex={setOpen} onClose={close} />
    </div>
  );
}
