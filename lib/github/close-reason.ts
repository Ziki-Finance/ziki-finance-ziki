import "server-only";
import type { GitHubClient } from "@/lib/github/client";
import type { PullRequestRef } from "@/lib/github/pull-request-url";

/**
 * Why a pull request was closed (docs/plans/github-pull-request-sync.md, "The reason for closing"). GitHub keeps no
 * reason for closing a pull request, so Ziki takes the closer's own comment written within ten minutes of closing, if
 * any. Read-only: Ziki never writes to GitHub.
 */
export const CLOSE_COMMENT_WINDOW_MS = 10 * 60_000;

export type CloseReason = { closedBy: string | null; closedAt: string | null; comment: string | null };

type IssueBody = { closed_by?: { login?: string } | null; closed_at?: string | null };
type CommentBody = { body?: string | null; created_at?: string; user?: { login?: string } | null };

/** The closer's comment nearest the close, within the window, or null. Pure: tested on its own. */
export function closerComment(comments: readonly CommentBody[], closedBy: string | null, closedAt: string | null): string | null {
  if (!closedBy || !closedAt) return null;
  const closed = Date.parse(closedAt);
  let best: { text: string; gap: number } | null = null;
  for (const comment of comments) {
    if (comment.user?.login?.toLowerCase() !== closedBy.toLowerCase() || !comment.body?.trim() || !comment.created_at) continue;
    const gap = Math.abs(Date.parse(comment.created_at) - closed);
    if (gap <= CLOSE_COMMENT_WINDOW_MS && (!best || gap < best.gap)) best = { text: comment.body.trim(), gap };
  }
  return best?.text ?? null;
}

/** The reason as one line for the issue's history: the closer and their comment, cut to a readable length. */
export function closeReasonText(reason: CloseReason): string {
  const who = reason.closedBy ? `@${reason.closedBy}` : "someone";
  if (!reason.comment) return `Closed on GitHub by ${who} without a comment.`;
  const oneLine = reason.comment.replace(/\s+/g, " ").trim();
  return `Closed on GitHub by ${who}: "${oneLine.length > 280 ? `${oneLine.slice(0, 277)}...` : oneLine}"`;
}

export async function readCloseReason(client: GitHubClient, ref: PullRequestRef): Promise<CloseReason> {
  const repo = `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const issue = await client.getOrNull<IssueBody>(`${repo}/issues/${ref.number}`);
  const closedBy = issue?.closed_by?.login ?? null;
  const closedAt = issue?.closed_at ?? null;
  if (!closedBy || !closedAt) return { closedBy, closedAt, comment: null };
  const since = new Date(Date.parse(closedAt) - CLOSE_COMMENT_WINDOW_MS).toISOString();
  const comments = (await client.getOrNull<CommentBody[]>(`${repo}/issues/${ref.number}/comments?since=${encodeURIComponent(since)}&per_page=50`)) ?? [];
  return { closedBy, closedAt, comment: closerComment(comments, closedBy, closedAt) };
}
