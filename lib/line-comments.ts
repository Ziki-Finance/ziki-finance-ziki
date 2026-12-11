import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Feedback on exact lines of an issue's pull request (#694). A person leaves a comment on one changed line from the
 * issue page; the agent working on it sees it with its file and line in the issue's API read and on
 * `GET /api/v1/issues/{id}/line-comments`, replies, and marks it addressed with the commit that fixes it. It stays
 * open on the issue until a person confirms it, so they can see what is still open before verifying the fix.
 * Comments on the issue itself and GitHub's own review comments are untouched.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const LINE_COMMENT_STATUSES = ["open", "addressed", "resolved"] as const;
export type LineCommentStatus = (typeof LINE_COMMENT_STATUSES)[number];

const SHA = /^[0-9a-f]{7,40}$/i;

export class LineCommentError extends Error {
  constructor(public status: 403 | 404 | 409 | 422, public code: string, message: string) {
    super(message);
  }
}

export type LineCommentView = {
  id: string;
  path: string;
  line: number;
  pullRequestUrl: string | null;
  headSha: string | null;
  body: string;
  author: string;
  status: LineCommentStatus;
  addressedSha: string | null;
  addressedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  replies: { id: string; body: string; author: string; agent: boolean; createdAt: string }[];
};

const lineCommentSelect = {
  id: true,
  path: true,
  line: true,
  pullRequestUrl: true,
  headSha: true,
  body: true,
  status: true,
  addressedSha: true,
  addressedAt: true,
  resolvedAt: true,
  createdAt: true,
  user: { select: { name: true } },
  agent: { select: { name: true } },
  replies: {
    orderBy: { createdAt: "asc" },
    select: { id: true, body: true, createdAt: true, user: { select: { name: true } }, agent: { select: { name: true } } },
  },
} satisfies Prisma.LineCommentSelect;

function statusOf(value: string): LineCommentStatus {
  return (LINE_COMMENT_STATUSES as readonly string[]).includes(value) ? (value as LineCommentStatus) : "open";
}

function view(row: Prisma.LineCommentGetPayload<{ select: typeof lineCommentSelect }>): LineCommentView {
  return {
    id: row.id,
    path: row.path ?? "",
    line: row.line ?? 0,
    pullRequestUrl: row.pullRequestUrl,
    headSha: row.headSha,
    body: row.body,
    author: row.agent?.name ?? row.user?.name ?? "Someone",
    status: statusOf(row.status),
    addressedSha: row.addressedSha,
    addressedAt: row.addressedAt?.toISOString() ?? null,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    replies: row.replies.map((reply) => ({
      id: reply.id,
      body: reply.body,
      author: reply.agent?.name ?? reply.user?.name ?? "Someone",
      agent: Boolean(reply.agent),
      createdAt: reply.createdAt.toISOString(),
    })),
  };
}

/** An issue's line comments, oldest first; `openOnly` leaves out the resolved ones. */
export async function lineComments(db: Db, bugId: string, options: { openOnly?: boolean } = {}): Promise<LineCommentView[]> {
  const rows = await db.lineComment.findMany({
    where: { bugId, parentId: null, ...(options.openOnly ? { status: { not: "resolved" } } : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: lineCommentSelect,
  });
  return rows.map(view);
}

function cleanBody(body: string): string {
  const text = body.trim();
  if (!text) throw new LineCommentError(422, "empty_comment", "Write the feedback.");
  return text.slice(0, 8_000);
}

/** A person's comment on one changed line of the issue's linked pull request. */
export async function addLineComment(
  db: Db,
  input: { bugId: string; userId: string; path: string; line: number; body: string; headSha?: string | null },
): Promise<LineCommentView> {
  const issue = await db.bug.findFirst({ where: { id: input.bugId, isDeleted: false }, select: { id: true, pullRequestUrl: true } });
  if (!issue) throw new LineCommentError(404, "not_found", "This issue no longer exists or was deleted.");
  if (!issue.pullRequestUrl) throw new LineCommentError(409, "no_pull_request", "This issue has no linked pull request to comment on.");
  const path = input.path.trim();
  if (!path || path.length > 1_000 || !Number.isInteger(input.line) || input.line < 1) {
    throw new LineCommentError(422, "invalid_line", "Pick a changed line to comment on.");
  }
  const row = await db.lineComment.create({
    data: {
      bugId: issue.id,
      pullRequestUrl: issue.pullRequestUrl,
      path,
      line: input.line,
      headSha: input.headSha && SHA.test(input.headSha) ? input.headSha : null,
      body: cleanBody(input.body),
      userId: input.userId,
    },
    select: lineCommentSelect,
  });
  return view(row);
}

async function topLevel(db: Db, bugId: string, commentId: string) {
  const row = await db.lineComment.findFirst({ where: { id: commentId, bugId, parentId: null }, select: { id: true, status: true } });
  if (!row) throw new LineCommentError(404, "not_found", "No line comment with that id on this issue.");
  return row;
}

/** A reply under a line comment, from a person or an agent. */
export async function replyToLineComment(
  db: Db,
  input: { bugId: string; commentId: string; body: string; userId: string | null; agentId: string | null },
): Promise<LineCommentView> {
  const parent = await topLevel(db, input.bugId, input.commentId);
  await db.lineComment.create({ data: { bugId: input.bugId, parentId: parent.id, body: cleanBody(input.body), userId: input.userId, agentId: input.agentId } });
  return view(await db.lineComment.findUniqueOrThrow({ where: { id: parent.id }, select: lineCommentSelect }));
}

/** The agent working on the issue says the commit `sha` addresses the feedback; a person still confirms it. */
export async function markLineCommentAddressed(
  db: Db,
  input: { bugId: string; commentId: string; agentId: string; commitSha: string; note?: string | null },
): Promise<LineCommentView> {
  const sha = input.commitSha.trim();
  if (!SHA.test(sha)) throw new LineCommentError(422, "invalid_commit", "commitSha must be the commit's hash (7 to 40 hex characters).");
  const holds = await db.issueClaim.findFirst({ where: { bugId: input.bugId, agentId: input.agentId, releasedAt: null, status: "active" }, select: { id: true } });
  if (!holds) throw new LineCommentError(403, "not_holder", "Only the agent working on this issue marks its line comments addressed.");
  const comment = await topLevel(db, input.bugId, input.commentId);
  if (comment.status === "resolved") throw new LineCommentError(409, "already_resolved", "A person already confirmed this one.");
  await db.lineComment.update({
    where: { id: comment.id },
    data: { status: "addressed", addressedSha: sha, addressedAt: new Date(), addressedByAgentId: input.agentId },
  });
  if (input.note?.trim()) {
    await db.lineComment.create({ data: { bugId: input.bugId, parentId: comment.id, body: cleanBody(input.note), agentId: input.agentId, userId: null } });
  }
  return view(await db.lineComment.findUniqueOrThrow({ where: { id: comment.id }, select: lineCommentSelect }));
}

/** A person confirms the feedback is dealt with, or opens it again. */
export async function setLineCommentResolved(db: Db, input: { bugId: string; commentId: string; userId: string; resolved: boolean }): Promise<LineCommentView> {
  const comment = await topLevel(db, input.bugId, input.commentId);
  const current = await db.lineComment.findUniqueOrThrow({ where: { id: comment.id }, select: { addressedSha: true } });
  await db.lineComment.update({
    where: { id: comment.id },
    data: input.resolved
      ? { status: "resolved", resolvedById: input.userId, resolvedAt: new Date() }
      : { status: current.addressedSha ? "addressed" : "open", resolvedById: null, resolvedAt: null },
  });
  return view(await db.lineComment.findUniqueOrThrow({ where: { id: comment.id }, select: lineCommentSelect }));
}

/** One changed line of a file's patch, numbered in the new version (null for a removed line). */
export type DiffLine = { kind: "add" | "del" | "context" | "hunk"; text: string; newLine: number | null; oldLine: number | null };

/** GitHub's unified patch for one file, as lines numbered in the old and new versions. */
export function parsePatch(patch: string | null | undefined): DiffLine[] {
  if (!patch) return [];
  const lines: DiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  for (const raw of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      lines.push({ kind: "hunk", text: raw, newLine: null, oldLine: null });
    } else if (raw.startsWith("+")) {
      lines.push({ kind: "add", text: raw.slice(1), newLine: newLine++, oldLine: null });
    } else if (raw.startsWith("-")) {
      lines.push({ kind: "del", text: raw.slice(1), newLine: null, oldLine: oldLine++ });
    } else if (raw.startsWith("\\")) {
      continue;
    } else {
      lines.push({ kind: "context", text: raw.slice(1), newLine: newLine++, oldLine: oldLine++ });
    }
  }
  return lines;
}
