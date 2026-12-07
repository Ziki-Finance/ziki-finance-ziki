"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_AUDIO_BYTES } from "@/lib/attachments";

/** Longest voice note: well under the audio size limit at any browser's bitrate. */
const MAX_RECORDING_MS = 10 * 60 * 1000;

/** Containers the browser may record into, best first: WebM/Opus (Chrome, Firefox), MP4 (Safari), Ogg. */
const MIME_CHOICES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];

const EXTENSION: Record<string, string> = { webm: "webm", mp4: "m4a", ogg: "ogg" };

function recordingMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return MIME_CHOICES.find((type) => MediaRecorder.isTypeSupported(type));
}

/** `voice-note-2026-12-04-18-30-05.webm`: findable, and the extension matches what was recorded. */
export function voiceNoteFilename(mimeType: string, now = new Date()): string {
  const container = /^audio\/(\w+)/.exec(mimeType)?.[1] ?? "webm";
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `voice-note-${stamp}.${EXTENSION[container] ?? "webm"}`;
}

function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Record a voice note in the browser (#audio-attachments). The recording is
 * handed back as a File, to upload the same way as a picked audio file. Hidden
 * where the browser can't record.
 */
export function VoiceRecorder({
  onRecorded,
  disabled = false,
  compact = false,
}: {
  onRecorded: (file: File) => void;
  disabled?: boolean;
  /** An icon-only button, for the Markdown editor's toolbar. */
  compact?: boolean;
}) {
  const [supported, setSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const sizeRef = useRef(0);
  const discardRef = useRef(false);
  const onRecordedRef = useRef(onRecorded);
  useEffect(() => {
    onRecordedRef.current = onRecorded;
  });

  useEffect(() => {
    // Known only in the browser, so the server render and the first client render agree.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection after mount
    setSupported(typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined");
  }, []);

  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const ms = Date.now() - started;
      setElapsed(ms);
      if (ms >= MAX_RECORDING_MS) recorderRef.current?.stop();
    }, 250);
    return () => window.clearInterval(timer);
  }, [recording]);

  // Leaving the page mid-recording releases the microphone.
  useEffect(
    () => () => {
      discardRef.current = true;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function start() {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : "";
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Microphone access was blocked. Allow it in your browser to record."
          : name === "NotFoundError"
            ? "No microphone found."
            : "Couldn't start recording.",
      );
      return;
    }
    const mimeType = recordingMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setError("This browser can't record audio.");
      return;
    }
    streamRef.current = stream;
    recorderRef.current = recorder;
    chunksRef.current = [];
    sizeRef.current = 0;
    discardRef.current = false;
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      chunksRef.current.push(event.data);
      sizeRef.current += event.data.size;
      // Stop before the file would be refused for its size.
      if (sizeRef.current > MAX_AUDIO_BYTES * 0.95 && recorder.state === "recording") recorder.stop();
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
      setRecording(false);
      setElapsed(0);
      if (discardRef.current || chunksRef.current.length === 0) return;
      const type = (recorder.mimeType || mimeType || "audio/webm").split(";")[0];
      const blob = new Blob(chunksRef.current, { type });
      chunksRef.current = [];
      onRecordedRef.current(new File([blob], voiceNoteFilename(type), { type }));
    };
    recorder.start(1000);
    setRecording(true);
  }

  function stop(discard: boolean) {
    discardRef.current = discard;
    recorderRef.current?.stop();
  }

  if (!supported) return null;

  if (recording) {
    return (
      <span className="inline-flex items-center gap-2" role="group" aria-label="Recording a voice note">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-zk-bad-fg" aria-live="polite">
          <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-zk-bad-fg" />
          <span className="tabular-nums">{clock(elapsed)}</span>
        </span>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => stop(false)}
          className="inline-flex items-center rounded-lg border border-zk-border bg-zk-surface px-3 py-1 text-sm font-medium text-zk-text hover:bg-zk-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
        >
          Stop and attach
        </button>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => stop(true)}
          className="rounded-lg px-2 py-1 text-sm text-zk-muted hover:text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
        >
          Discard
        </button>
      </span>
    );
  }

  const icon = (
    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M10 2a3 3 0 0 0-3 3v5a3 3 0 1 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M5.5 9.25a.75.75 0 0 0-1.5 0V10a6 6 0 0 0 5.25 5.95v1.3H7.5a.75.75 0 0 0 0 1.5h5a.75.75 0 0 0 0-1.5h-1.75v-1.3A6 6 0 0 0 16 10v-.75a.75.75 0 0 0-1.5 0V10a4.5 4.5 0 1 1-9 0v-.75Z" />
    </svg>
  );

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {compact ? (
        <button
          type="button"
          title="Record a voice note"
          aria-label="Record a voice note"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void start()}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded text-zk-text2 transition hover:bg-zk-chip hover:text-zk-text disabled:cursor-not-allowed disabled:opacity-40 sm:h-7 sm:w-7"
        >
          {icon}
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => void start()}
          // #1656: the microphone alone, the same height as Attach files; its name is in the label and tooltip.
          title="Record a voice note"
          aria-label="Record a voice note"
          className="inline-flex items-center justify-center rounded-lg border border-zk-border bg-zk-surface px-2.5 py-1.5 text-sm font-medium text-zk-text2 hover:bg-zk-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong disabled:pointer-events-none disabled:opacity-50"
        >
          <span className="flex h-5 items-center">{icon}</span>
        </button>
      )}
      {error ? (
        <span role="alert" className="text-xs text-zk-bad-fg">
          {error}
        </span>
      ) : null}
    </span>
  );
}
