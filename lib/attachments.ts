/**
 * File attachments on issues and comments (#215): screenshots, logs, PDFs
 * and HAR files, so people without a GitHub account can attach proof, and
 * voice notes and audio files (#audio-attachments), played inline.
 *
 * Files are stored in Postgres (model Attachment), checked here before they
 * are saved, and only ever served to signed-in users.
 */

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** Audio is bigger per minute than a screenshot: about 10 minutes of a voice note or an MP3. */
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
/** The largest single file any kind allows: what an upload body is read up to. */
export const MAX_UPLOAD_BYTES = Math.max(MAX_ATTACHMENT_BYTES, MAX_AUDIO_BYTES);
export const MAX_ATTACHMENTS_PER_ITEM = 5;

/** Shown next to the file picker. */
export const ATTACHMENT_HELP =
  "PNG, JPG, GIF, WebP, PDF, a text log / JSON / HAR file (up to 5 MB), or audio: MP3, M4A, OGG, WebM, WAV, FLAC (up to 10 MB). 5 per issue or comment.";

/** For the file input's `accept`; the real check is on the server. */
export const ATTACHMENT_ACCEPT =
  "image/png,image/jpeg,image/gif,image/webp,application/pdf,.txt,.log,.json,.har,.csv,audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.webm,.wav,.flac";

export type AttachmentKind = "image" | "pdf" | "text" | "audio";

const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "aac", "ogg", "oga", "opus", "webm", "wav", "flac", "mp4"]);

/** Whether a file the browser holds looks like audio, to apply the audio size limit before uploading. */
export function looksLikeAudio(file: { name: string; type: string }): boolean {
  return file.type.startsWith("audio/") || AUDIO_EXTENSIONS.has(extensionOf(file.name));
}

/** The size limit for one file of this kind. */
export function maxBytesFor(kind: AttachmentKind): number {
  return kind === "audio" ? MAX_AUDIO_BYTES : MAX_ATTACHMENT_BYTES;
}

/** The size limit the browser applies before uploading a file (the server checks again by its bytes). */
export function maxBytesForFile(file: { name: string; type: string }): number {
  return looksLikeAudio(file) ? MAX_AUDIO_BYTES : MAX_ATTACHMENT_BYTES;
}

export type DetectedType = { contentType: string; kind: AttachmentKind };

const TEXT_TYPES: Record<string, string> = {
  txt: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8",
  csv: "text/plain; charset=utf-8",
  json: "application/json; charset=utf-8",
  har: "application/json; charset=utf-8",
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((b, i) => bytes[offset + i] === b);
}

function extensionOf(filename: string) {
  const match = /\.([a-z0-9]{1,8})$/i.exec(filename.trim());
  return match ? match[1].toLowerCase() : "";
}

function isUtf8Text(bytes: Uint8Array) {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Works out what a file really is from its bytes, ignoring what the browser
 * claimed. Returns null for anything not allowed. Notably SVG and HTML are
 * never accepted: they can carry scripts.
 */
export function detectAttachmentType(bytes: Uint8Array, filename: string): DetectedType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { contentType: "image/png", kind: "image" };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { contentType: "image/jpeg", kind: "image" };
  }
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return { contentType: "image/gif", kind: "image" };
  }
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return { contentType: "image/webp", kind: "image" };
  }
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { contentType: "application/pdf", kind: "pdf" };
  }
  const audio = detectAudioType(bytes);
  if (audio) return { contentType: audio, kind: "audio" };
  const textType = TEXT_TYPES[extensionOf(filename)];
  if (textType && isUtf8Text(bytes)) {
    return { contentType: textType, kind: "text" };
  }
  return null;
}

/**
 * Audio by its container's signature (#audio-attachments): MP3 (ID3 tag or
 * an MPEG frame), AAC (ADTS), Ogg (Vorbis/Opus), WebM/Matroska (what browsers
 * record), WAV, FLAC, and MP4/M4A (what phones record). Called after the
 * image checks, so a JPEG's FF D8 is never taken for an MPEG frame.
 */
function detectAudioType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x49, 0x44, 0x33])) return "audio/mpeg";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    // Layer 00 is AAC's ADTS framing, whose sync word is 12 bits long.
    const layer = (bytes[1] >> 1) & 0x03;
    if (layer === 0) return (bytes[1] & 0xf0) === 0xf0 ? "audio/aac" : null;
    return "audio/mpeg";
  }
  if (startsWith(bytes, [0x4f, 0x67, 0x67, 0x53])) return "audio/ogg";
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "audio/webm";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x41, 0x56, 0x45], 8)) return "audio/wav";
  if (startsWith(bytes, [0x66, 0x4c, 0x61, 0x43])) return "audio/flac";
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    // HEIC and AVIF photos share the MP4 box format; they are not audio.
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    return /^(heic|heix|heim|heis|hevc|hevx|mif1|msf1|avif|avis)$/.test(brand) ? null : "audio/mp4";
  }
  return null;
}

export type AttachmentCheck =
  | { ok: true; contentType: string; kind: AttachmentKind; filename: string }
  | { ok: false; error: string; reason: "empty" | "too-large" | "type" };

export function checkAttachment(bytes: Uint8Array, filename: string): AttachmentCheck {
  if (bytes.byteLength === 0) return { ok: false, error: "That file is empty.", reason: "empty" };
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return tooLarge(MAX_UPLOAD_BYTES);
  const type = detectAttachmentType(bytes, filename);
  if (!type) {
    return { ok: false, error: "File type not supported.", reason: "type" };
  }
  if (bytes.byteLength > maxBytesFor(type.kind)) return tooLarge(maxBytesFor(type.kind));
  return { ok: true, ...type, filename: sanitizeFilename(filename, type.contentType) };
}

function tooLarge(limit: number): AttachmentCheck {
  return { ok: false, error: `Over ${formatBytes(limit)}. Try a smaller file.`, reason: "too-large" };
}

/** A filename safe to store and to put in a Content-Disposition header. */
export function sanitizeFilename(name: string, contentType = ""): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f"<>:|?*;]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-120);
  if (clean && clean !== "." && clean !== "..") return clean;
  const ext = contentType.startsWith("image/")
    ? contentType.slice(6)
    : contentType.includes("pdf")
      ? "pdf"
      : contentType.startsWith("audio/")
        ? (AUDIO_FILE_EXTENSION[contentType] ?? "audio")
        : "txt";
  return `attachment.${ext}`;
}

export const AUDIO_FILE_EXTENSION: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/webm": "webm",
  "audio/wav": "wav",
  "audio/flac": "flac",
  "audio/mp4": "m4a",
};

export function attachmentKind(contentType: string): AttachmentKind {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("audio/")) return "audio";
  if (contentType === "application/pdf") return "pdf";
  return "text";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Ids posted with a form, as one comma-separated field; deduped and capped. */
export function parseAttachmentIds(raw: FormDataEntryValue | null | undefined): string[] {
  if (typeof raw !== "string") return [];
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[a-z0-9]{8,40}$/i.test(id));
  return [...new Set(ids)].slice(0, MAX_ATTACHMENTS_PER_ITEM);
}

/** Per-user upload limit (#215), checked with lib/rate-limit.ts. */
export const UPLOAD_RATE_LIMIT = { max: 30, windowMs: 10 * 60 * 1000 };

/**
 * Headers for serving an attachment. Images and PDFs open in the browser;
 * text is downloaded. Everything is served with nosniff and a sandboxing CSP,
 * so even a file that slipped past the checks can't run script on our origin.
 */
export function attachmentResponseHeaders(a: {
  filename: string;
  contentType: string;
  size: number;
}): Record<string, string> {
  const inline = ["image", "pdf", "audio"].includes(attachmentKind(a.contentType));
  const ascii = a.filename.replace(/[^\x20-\x7e]/g, "_");
  return {
    "Content-Type": a.contentType,
    "Content-Length": String(a.size),
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
}

/**
 * The one byte range a `Range: bytes=…` header asks for, or null for the whole
 * file. Audio players ask for ranges to seek; "unsatisfiable" answers 416.
 * Several ranges at once are answered with the whole file.
 */
export function requestedRange(header: string | null, size: number): { start: number; end: number } | "unsatisfiable" | null {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!match || (match[1] === "" && match[2] === "")) return null;
  let start: number;
  let end: number;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (suffix === 0) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

/** An attachment's bytes as a response: the whole file, or the range asked for (#audio-attachments). */
export function attachmentResponse(
  file: { filename: string; contentType: string; size: number; data: Uint8Array },
  rangeHeader: string | null,
): Response {
  const headers = attachmentResponseHeaders(file);
  const data = new Uint8Array(file.data);
  const range = requestedRange(rangeHeader, data.byteLength);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Length": "0", "Content-Range": `bytes */${data.byteLength}` } });
  }
  if (!range) return new Response(data, { status: 200, headers });
  const part = data.subarray(range.start, range.end + 1);
  return new Response(part, {
    status: 206,
    headers: { ...headers, "Content-Length": String(part.byteLength), "Content-Range": `bytes ${range.start}-${range.end}/${data.byteLength}` },
  });
}
