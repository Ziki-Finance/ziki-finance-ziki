import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { organisationLimits } from "@/lib/plans";
import { IssueApiError } from "@/lib/agent-api/errors";
import {
  MAX_ATTACHMENTS_PER_ITEM,
  MAX_CALL_BYTES,
  checkAttachment,
  formatBytes,
  type AttachmentKind,
} from "@/lib/attachments";
import type { AttachmentTarget } from "@/lib/attachment-link";
import { checkPostForSecrets, type SecretPost } from "@/lib/security/secret-guard";

/**
 * Files sent with the call that uses them: a ticket, a comment, a reproduction, a plan or a delivery, from the app or
 * from an agent. There is no separate upload. Every file is checked before anything is written, and the files are
 * stored in the same transaction as what they belong to, so a refused call leaves nothing behind.
 *
 * Text in the call names one of its files as `file:<filename>`, as a whole value (a delivery's screenshot) or as a
 * Markdown link's address (`![Before](file:before.png)`). `withFileLinks` turns those into the file's own address.
 */
export type CallFile = {
  /** Given before the file is stored, so the text saved with it can already link to it. */
  id: string;
  filename: string;
  contentType: string;
  kind: AttachmentKind;
  bytes: Uint8Array;
  /** SHA-256 of the bytes: stands in for the id where a repeated call must compare equal. */
  digest: string;
};

/** A transaction that stores files may take longer than Prisma's five seconds. */
export const FILE_TRANSACTION = { timeout: 60_000, maxWait: 10_000 } as const;

export class CallFileError extends IssueApiError {
  constructor(status: number, code: string, message: string) {
    super(status, message, { error: code, message });
  }
}

type Sender = Pick<SecretPost, "organisationId" | "projectId" | "actor" | "source" | "bugId">;

/** Checks every file of one call (count, size, type, credentials in text files). Stores nothing. */
export async function checkCallFiles(parts: readonly unknown[], sender: Sender): Promise<CallFile[]> {
  // An empty file input posts one nameless, empty file.
  const sent = parts.filter((part) => !(part instanceof File && part.size === 0 && (!part.name || part.name === "undefined")));
  if (sent.some((part) => !(part instanceof File))) throw new CallFileError(400, "invalid_file", "Send each file as a file, not as text.");
  const files = sent as File[];
  if (files.length > MAX_ATTACHMENTS_PER_ITEM) {
    throw new CallFileError(422, "too_many_files", `At most ${MAX_ATTACHMENTS_PER_ITEM} files at once.`);
  }
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_CALL_BYTES) throw new CallFileError(413, "files_too_large", `These files are ${formatBytes(total)} together. At most ${formatBytes(MAX_CALL_BYTES)} at once.`);
  const checked: CallFile[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = checkAttachment(bytes, file.name);
    if (!check.ok) throw new CallFileError(check.reason === "too-large" ? 413 : 415, "invalid_file", `${file.name}: ${check.error}`);
    if (check.kind === "text") {
      const secrets = await checkPostForSecrets({ ...sender, fields: { [check.filename]: new TextDecoder().decode(bytes) }, noun: "this file" });
      if (!secrets.ok) throw new IssueApiError(422, secrets.message, { code: "secret_detected", secrets: secrets.secrets });
    }
    checked.push({
      id: randomUUID().replaceAll("-", ""),
      filename: check.filename,
      contentType: check.contentType,
      kind: check.kind,
      bytes,
      digest: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  return checked;
}

const WHOLE_VALUE = /^file:([^/\\\n]+)$/;
const MARKDOWN_ADDRESS = /\]\((?:<file:([^>/\\\n]+)>|file:([^)\s/\\]+))\)/g;
/** Code is shown as written: a `file:` address in it is an example, not a file. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;

function addressOf(name: string, files: readonly CallFile[]): string {
  let plain = name.trim();
  try {
    plain = decodeURIComponent(plain);
  } catch {
    // Not percent-encoded: the name is used as it is.
  }
  const named = files.filter((file) => file.filename === plain || file.filename === name.trim());
  if (named.length === 0) throw new CallFileError(422, "file_not_sent", `"${plain}" isn't one of the files sent with this. Attach it again, or take it out of the text.`);
  if (named.length > 1) throw new CallFileError(422, "file_name_repeated", `Two files are named "${plain}". Give each file its own name.`);
  return `/api/attachments/${named[0].id}`;
}

function linkText(text: string, files: readonly CallFile[]): string {
  if (!text.includes("file:")) return text;
  const whole = WHOLE_VALUE.exec(text.trim());
  if (whole) return addressOf(whole[1], files);
  return text
    .split(CODE)
    .map((piece, index) => (index % 2 ? piece : piece.replace(MARKDOWN_ADDRESS, (_match, bracketed?: string, bare?: string) => `](${addressOf(bracketed ?? bare ?? "", files)})`)))
    .join("");
}

/** The same value with every `file:<filename>` in its strings replaced by that file's address. */
export function withFileLinks<T>(value: T, files: readonly CallFile[]): T {
  if (typeof value === "string") return linkText(value, files) as T;
  if (Array.isArray(value)) return value.map((item) => withFileLinks(item, files)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withFileLinks(item, files)])) as T;
  }
  return value;
}

/** Text with each file's digest in place of its new id, so the same call sent twice reads the same. */
export function withFileDigests(text: string, files: readonly CallFile[]): string {
  return files.reduce((result, file) => result.replaceAll(file.id, file.digest), text);
}

/** Bytes an organisation's files take up, and how many its plan lets it store (lib/plans.ts). */
export async function storageUse(db: PrismaClient | Prisma.TransactionClient, organisationId: string): Promise<{ usedBytes: number; quotaBytes: number }> {
  const [used, { limits }] = await Promise.all([
    db.attachment.aggregate({ where: { organisationId }, _sum: { size: true } }),
    organisationLimits(db, organisationId),
  ]);
  return { usedBytes: used._sum.size ?? 0, quotaBytes: limits.storageMb * 1024 * 1024 };
}

/** Refuses `incoming` more bytes when they don't fit. The row lock makes calls at the same moment count each other. */
export async function holdStorage(tx: Prisma.TransactionClient, organisationId: string, incoming: number): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Organisation" WHERE "id" = ${organisationId} FOR UPDATE`;
  const { usedBytes, quotaBytes } = await storageUse(tx, organisationId);
  if (usedBytes + incoming > quotaBytes) {
    throw new CallFileError(
      413,
      "storage_quota_exceeded",
      `This organisation has used ${formatBytes(usedBytes)} of its ${formatBytes(quotaBytes)} for files, so ${formatBytes(incoming)} more doesn't fit. Delete files that aren't needed, move to a plan with more space, or send this without files.`,
    );
  }
}

/** Stores a call's files on what they were sent with, inside its transaction and within the organisation's quota. */
export async function storeCallFiles(
  tx: Prisma.TransactionClient,
  files: readonly CallFile[],
  { uploaderId, organisationId, ...target }: { uploaderId: string; organisationId: string } & AttachmentTarget,
): Promise<string[]> {
  if (files.length === 0) return [];
  await holdStorage(tx, organisationId, files.reduce((sum, file) => sum + file.bytes.byteLength, 0));
  for (const file of files) {
    await tx.attachment.create({
      data: {
        id: file.id,
        uploaderId,
        organisationId,
        ...target,
        filename: file.filename,
        contentType: file.contentType,
        size: file.bytes.byteLength,
        data: Buffer.from(file.bytes),
      },
      select: { id: true },
    });
  }
  return files.map((file) => file.id);
}

/** What a call that stored files answers with about them. */
export const callFileViews = (files: readonly CallFile[]) =>
  files.map((file) => ({ id: file.id, filename: file.filename, contentType: file.contentType, size: file.bytes.byteLength, url: `/api/attachments/${file.id}` }));
