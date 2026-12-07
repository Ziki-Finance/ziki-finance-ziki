"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { canContributeToProject } from "@/lib/project-permissions";
import { ACTION_RATE_LIMITS, consumeRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { githubClientFor } from "@/lib/github/client";
import { parsePullRequestUrl } from "@/lib/github/pull-request-url";
import { publishWebEvent } from "@/lib/agent-api/web-events";
import {
  addLineComment,
  LineCommentError,
  parsePatch,
  replyToLineComment,
  setLineCommentResolved,
  type DiffLine,
  type LineCommentView,
} from "@/lib/line-comments";

/**
 * The issue page's side of line comments (#694): the linked pull request's changed files, read from GitHub when the
 * panel opens, and a person's comments on their lines. Only people who may work in the project comment.
 */

export type PullRequestFile = { path: string; status: string; additions: number; deletions: number; lines: DiffLine[]; tooLarge: boolean };

async function issueFor(issueId: string) {
  const user = await requireUser();
  const issue = await prisma.bug.findFirst({
    where: { id: issueId, isDeleted: false },
    select: { id: true, organisationId: true, projectId: true, pullRequestUrl: true, project: { select: { githubInstallationId: true } } },
  });
  if (!issue || !(await canContributeToProject(user, issue.projectId, issue.organisationId))) return { user, issue: null };
  return { user, issue };
}

export async function loadPullRequestFilesAction(issueId: string): Promise<{ files?: PullRequestFile[]; headSha?: string | null; error?: string }> {
  const { user, issue } = await issueFor(issueId);
  if (!issue) return { error: "You can't see this pull request." };
  const limit = await consumeRateLimit(`pr-files:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  const ref = parsePullRequestUrl(issue.pullRequestUrl);
  if (!ref) return { error: "This issue has no linked pull request." };
  try {
    const client = await githubClientFor(issue.project);
    const repo = `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
    const [pull, files] = await Promise.all([
      client.getOrNull<{ head: { sha: string } }>(`${repo}/pulls/${ref.number}`),
      client.getOrNull<{ filename: string; status: string; additions: number; deletions: number; patch?: string }[]>(`${repo}/pulls/${ref.number}/files?per_page=100`),
    ]);
    if (!pull || !files) return { error: "GitHub doesn't know this pull request." };
    return {
      headSha: pull.head.sha,
      files: files.map((file) => ({
        path: file.filename,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        lines: parsePatch(file.patch),
        tooLarge: !file.patch && file.additions + file.deletions > 0,
      })),
    };
  } catch (error) {
    return { error: error instanceof Error ? `Couldn't read the changed files: ${error.message}` : "Couldn't read the changed files." };
  }
}

type Result = { comment?: LineCommentView; error?: string };

async function run(issueId: string, act: (userId: string) => Promise<LineCommentView>): Promise<Result> {
  const { user, issue } = await issueFor(issueId);
  if (!issue) return { error: "Only people who work in this project can comment on its lines." };
  const limit = await consumeRateLimit(`line-comment:${user.id}`, ACTION_RATE_LIMITS.addComment);
  if (!limit.allowed) return { error: RATE_LIMIT_MESSAGE };
  try {
    const comment = await act(user.id);
    revalidatePath("/[org]/[project]", "layout");
    return { comment };
  } catch (error) {
    if (error instanceof LineCommentError) return { error: error.message };
    throw error;
  }
}

export async function addLineCommentAction(issueId: string, path: string, line: number, body: string, headSha: string | null): Promise<Result> {
  return run(issueId, (userId) =>
    prisma.$transaction(async (tx) => {
      const comment = await addLineComment(tx, { bugId: issueId, userId, path, line, body, headSha });
      await publishWebEvent(tx, { bugId: issueId, type: "issue.line_comment", actorUserId: userId, payload: { lineCommentId: comment.id, path: comment.path, line: comment.line, body: comment.body } });
      return comment;
    }),
  );
}

export async function replyLineCommentAction(issueId: string, commentId: string, body: string): Promise<Result> {
  return run(issueId, (userId) => replyToLineComment(prisma, { bugId: issueId, commentId, body, userId, agentId: null }));
}

export async function resolveLineCommentAction(issueId: string, commentId: string, resolved: boolean): Promise<Result> {
  return run(issueId, (userId) => setLineCommentResolved(prisma, { bugId: issueId, commentId, userId, resolved }));
}
