"use client";

import { useEffect, useRef, useState } from "react";
import { BrokenShot, SafeImg } from "@/components/safe-img";
import { attachmentKind, formatBytes } from "@/lib/attachments";

export type PreviewAttachment = { id: string; url: string; filename: string; contentType: string; size: number };

/** Text files longer than this are cut in the preview; "Open original" shows the whole file. */
const TEXT_PREVIEW_CHARS = 200_000;

/**
 * An attachment opened over the page (#attachment-preview): a picture fitted to the window, a PDF in a frame, a text
 * file's contents, an audio player, or a download link for anything else. Arrows (and the arrow keys) step to the
 * others, "Open original" opens the file itself, and Esc, × or a click outside closes it.
 */
export function AttachmentPreview({
  attachments,
  index,
  onIndex,
  onClose,
}: {
  attachments: PreviewAttachment[];
  /** The one open, or null when the preview is closed. */
  index: number | null;
  onIndex: (index: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = index !== null && attachments[index] !== undefined;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const file = open ? attachments[index] : null;
  const many = attachments.length > 1;
  const step = (by: number) => {
    if (index === null) return;
    onIndex((index + by + attachments.length) % attachments.length);
  };

  // The arrow keys step through the attachments while the preview is open.
  useEffect(() => {
    if (!open || attachments.length < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      onIndex((index! + (event.key === "ArrowRight" ? 1 : -1) + attachments.length) % attachments.length);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, index, attachments.length, onIndex]);

  return (
    <dialog
      ref={ref}
      aria-label={file ? file.filename : "Attachment"}
      onClose={onClose}
      className="m-auto max-h-none max-w-none overflow-visible bg-transparent p-0 backdrop:bg-black/70 backdrop:backdrop-blur-[2px]"
    >
      {/* A click outside the window closes it: this button fills the screen behind it. */}
      {file ? <button type="button" tabIndex={-1} aria-label="Close preview" onClick={onClose} className="fixed inset-0 cursor-default bg-transparent" /> : null}
      {file ? (
        <figure className="relative m-0 flex max-h-[92vh] w-[min(1100px,94vw)] flex-col overflow-hidden rounded-2xl bg-zk-surface shadow-none">
          <div className="flex items-center justify-between gap-3 border-b border-zk-border px-4 py-2.5">
            <figcaption className="min-w-0 truncate text-[13.5px] font-semibold text-zk-text">
              {file.filename}
              <span className="ml-2 font-normal text-zk-muted">{formatBytes(file.size)}</span>
              {many ? <span className="ml-2 font-normal text-zk-muted">· {index! + 1} of {attachments.length}</span> : null}
            </figcaption>
            <div className="flex shrink-0 items-center gap-1">
              <a href={file.url} target="_blank" rel="noopener noreferrer" className="rounded-lg px-2 py-1 text-[13px] font-medium text-zk-accent hover:bg-zk-chip">
                Open original
              </a>
              <button type="button" onClick={onClose} aria-label="Close preview" className="flex h-8 w-8 items-center justify-center rounded-lg text-zk-muted hover:bg-zk-chip hover:text-zk-text">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center bg-zk-bg">
            <PreviewBody key={file.id} file={file} />
            {many ? (
              <>
                <button type="button" onClick={() => step(-1)} aria-label="Previous attachment" className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
                </button>
                <button type="button" onClick={() => step(1)} aria-label="Next attachment" className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
                </button>
              </>
            ) : null}
          </div>
        </figure>
      ) : null}
    </dialog>
  );
}

function PreviewBody({ file }: { file: PreviewAttachment }) {
  const kind = attachmentKind(file.contentType);
  if (kind === "image") {
    return <SafeImg src={file.url} alt={file.filename} loading="eager" className="max-h-[calc(92vh-52px)] w-auto max-w-full object-contain" fallback={<BrokenShot className="min-h-[240px] text-[13px]" />} />;
  }
  if (kind === "pdf") {
    return <iframe src={file.url} title={file.filename} className="h-[calc(92vh-52px)] w-full border-0 bg-white" />;
  }
  if (kind === "video") {
    // eslint-disable-next-line jsx-a11y/media-has-caption -- a person's own recording has no caption track to offer; the header names it.
    return <video controls preload="metadata" src={file.url} className="max-h-[calc(92vh-52px)] w-full" aria-label={`Play ${file.filename}`} />;
  }
  if (kind === "audio") {
    return (
      <div className="flex w-full flex-col items-center gap-3 px-8 py-12">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- a person's own voice note or audio file has no caption track to offer; the header names it. */}
        <audio controls autoPlay={false} preload="metadata" src={file.url} className="w-full max-w-lg" aria-label={`Play ${file.filename}`} />
      </div>
    );
  }
  return <TextPreview file={file} />;
}

type TextState = { status: "loading" } | { status: "ready"; text: string; cut: boolean } | { status: "error" };

function TextPreview({ file }: { file: PreviewAttachment }) {
  const [state, setState] = useState<TextState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    fetch(file.url, { signal: controller.signal, credentials: "same-origin" })
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.text();
      })
      .then((text) => setState({ status: "ready", text: text.slice(0, TEXT_PREVIEW_CHARS), cut: text.length > TEXT_PREVIEW_CHARS }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, [file.url]);

  if (state.status === "loading") return <p className="px-6 py-16 text-[13px] text-zk-muted">Loading…</p>;
  if (state.status === "error") return <DownloadOnly file={file} note="This file couldn't be shown here." />;
  return (
    <div className="h-[calc(92vh-52px)] w-full overflow-auto">
      <pre className="m-0 whitespace-pre-wrap break-words p-4 font-mono text-[12.5px] leading-relaxed text-zk-text">{state.text}</pre>
      {state.cut ? <p className="px-4 pb-4 text-[12.5px] text-zk-muted">The file is longer than this; open the original to see all of it.</p> : null}
    </div>
  );
}

function DownloadOnly({ file, note }: { file: PreviewAttachment; note?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-8 py-16 text-center">
      {note ? <p className="text-[13px] text-zk-muted">{note}</p> : null}
      <p className="text-[14px] font-semibold text-zk-text">{file.filename}</p>
      <a href={file.url} download={file.filename} className="rounded-lg border border-zk-border bg-zk-surface px-3 py-1.5 text-[13px] font-medium text-zk-accent hover:bg-zk-chip">
        Download
      </a>
    </div>
  );
}
