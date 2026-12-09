import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enqueue } from "@/lib/jobs/queue";
import { githubClientFor } from "@/lib/github/client";
import { parseGitHubRepoUrl, sameRepo, type RepoRef } from "@/lib/github/pull-request-url";
import { projectRepoRefs, type ProjectRepositories } from "@/lib/github/project-repositories";

/**
 * #1670: two cheap checks on what agents write, run in the same request.
 *
 * - Repeats: each comment stores a hash of its normalised body (trimmed, whitespace collapsed, lower-case). The same
 *   author posting the same hash on the same ticket within REPEAT_WINDOW_MS is refused (409 `duplicate_comment`,
 *   naming the earlier one), and so is the same hash on COPY_PASTE_TICKETS other tickets within the hour.
 * - Cited file paths: checked against the repository's latest known file list (RepositoryFileList, read through the
 *   GitHub App in the background, never at write time). Ones not in it are marked "not found in the repository", not
 *   refused. With no list yet, nothing is marked and a read is queued.
 */

type Db = PrismaClient | Prisma.TransactionClient;

/** A repeat on the same ticket, by the same author, within this long is refused. */
export const REPEAT_WINDOW_MS = 3 * 24 * 60 * 60_000;
/** The same text on this many other tickets within COPY_PASTE_WINDOW_MS is copy-paste: refused. */
export const COPY_PASTE_TICKETS = 3;
export const COPY_PASTE_WINDOW_MS = 60 * 60_000;
/** A file list older than this is read again (in the background) when a comment cites paths. */
const FILE_LIST_STALE_MS = 24 * 60 * 60_000;

/** The body as compared for repeats. Pure. */
export function normaliseCommentBody(body: string): string {
  return body.trim().replace(/\s+/g, " ").toLowerCase();
}

export function commentBodyHash(body: string): string {
  return createHash("sha256").update(normaliseCommentBody(body), "utf8").digest("hex");
}

export type CommentRepeat =
  | { kind: "same_ticket"; commentId: string; postedAt: Date }
  | { kind: "copy_paste"; tickets: number };

/** The earlier comment this one repeats, or copy-paste across tickets; null when it is new. */
export async function findCommentRepeat(
  db: Db,
  input: { authorId: string; agentId: string | null; bugId: string; bodyHash: string; now?: Date },
): Promise<CommentRepeat | null> {
  const now = input.now ?? new Date();
  const author = { authorId: input.authorId, agentId: input.agentId };
  const same = await db.comment.findFirst({
    where: { ...author, bugId: input.bugId, bodyHash: input.bodyHash, deletedAt: null, createdAt: { gte: new Date(now.getTime() - REPEAT_WINDOW_MS) } },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true },
  });
  if (same) return { kind: "same_ticket", commentId: same.id, postedAt: same.createdAt };
  const elsewhere = await db.comment.findMany({
    where: { ...author, bodyHash: input.bodyHash, deletedAt: null, bugId: { not: input.bugId }, createdAt: { gte: new Date(now.getTime() - COPY_PASTE_WINDOW_MS) } },
    distinct: ["bugId"],
    select: { bugId: true },
    take: COPY_PASTE_TICKETS,
  });
  return elsewhere.length >= COPY_PASTE_TICKETS ? { kind: "copy_paste", tickets: elsewhere.length } : null;
}

/** What a refused repeat says. */
export function repeatMessage(repeat: CommentRepeat): string {
  return repeat.kind === "same_ticket"
    ? "You already posted this comment on this ticket. Edit or reply to it instead of posting it again."
    : `You posted this same comment on ${repeat.tickets} other tickets in the last hour. Write what is true of this ticket instead.`;
}

const PATH_PATTERN = /(?:^|[\s`'"(\[])((?:[\w.@()[\]-]+\/)+[\w.@()[\]-]+\.[A-Za-z0-9]{1,10})(?::\d+(?:-\d+)?)?(?=$|[\s`'")\],;:.!?])/g;

/** The file paths a text cites, such as `lib/agent-api/issues.ts:583`: at least one folder and an extension. Pure. */
export function citedPaths(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PATH_PATTERN)) {
    const path = match[1].replace(/^\.\//, "");
    const start = match.index ?? 0;
    // Part of a web address, not a path in the repository.
    if (/(?:https?:\/\/|www\.)\S*$/.test(text.slice(Math.max(0, start - 200), start + 1))) continue;
    if (path.startsWith("/") || path.includes("..")) continue;
    found.add(path);
    if (found.size >= 50) break;
  }
  return [...found];
}

/** Which of `paths` a file list doesn't have. A path given from a subfolder (`web/lib/x.ts` vs `lib/x.ts`) counts. Pure. */
export function pathsNotIn(paths: readonly string[], list: readonly string[]): string[] {
  const known = new Set(list);
  return paths.filter((path) => !known.has(path) && !list.some((file) => file.endsWith(`/${path}`) || path.endsWith(`/${file}`)));
}

function repoKey(ref: RepoRef): string {
  return `https://github.com/${ref.owner}/${ref.repo}`.toLowerCase();
}

/**
 * The cited paths not found in any of the project's repositories' latest known file lists. Empty when it cites none,
 * or when no list is known yet (a read is queued for next time) or a list was cut short.
 */
export async function missingCitedPaths(db: Db, project: ProjectRepositories, text: string, now: Date = new Date()): Promise<string[]> {
  const paths = citedPaths(text);
  if (!paths.length) return [];
  const repos = projectRepoRefs(project);
  if (!repos.length) return [];
  const lists = await db.repositoryFileList.findMany({ where: { repoUrl: { in: repos.map(repoKey) } } });
  for (const repo of repos) {
    const list = lists.find((row) => row.repoUrl === repoKey(repo));
    if (!list || now.getTime() - list.fetchedAt.getTime() > FILE_LIST_STALE_MS) {
      await queueFileListRead(repo, installationFor(project, repo), now).catch(() => undefined);
    }
  }
  // Every repository's list is needed to say a path is in none of them; a list cut short can't say so.
  if (lists.length < repos.length || lists.some((row) => row.truncated)) return [];
  const all = lists.flatMap((row) => row.paths);
  return pathsNotIn(paths, all);
}

function installationFor(project: ProjectRepositories, repo: RepoRef): string | null {
  const listed = (project.repositories ?? []).find((row) => {
    const ref = parseGitHubRepoUrl(row.url);
    return ref ? sameRepo(ref, repo) : false;
  });
  return listed?.githubInstallationId ?? project.githubInstallationId ?? null;
}

/** Queue a read of a repository's file list, at most once an hour. */
export async function queueFileListRead(repo: RepoRef, installationId: string | null, now: Date = new Date()): Promise<void> {
  const hour = Math.floor(now.getTime() / 3_600_000);
  await enqueue("github.file-list", `${repoKey(repo)}:${hour}`, { owner: repo.owner, repo: repo.repo, installationId });
}

type GhTree = { sha: string; truncated: boolean; tree: { path: string; type: string }[] };

/** The `github.file-list` job: read the default branch's files through the GitHub App and keep the list. */
export async function readRepositoryFileList(payload: { owner: string; repo: string; installationId: string | null }): Promise<void> {
  const client = await githubClientFor({ githubInstallationId: payload.installationId });
  const path = `/repos/${encodeURIComponent(payload.owner)}/${encodeURIComponent(payload.repo)}`;
  const info = await client.getOrNull<{ default_branch: string }>(path);
  if (!info) return;
  const tree = await client.getOrNull<GhTree>(`${path}/git/trees/${encodeURIComponent(info.default_branch)}?recursive=1`);
  if (!tree) return;
  const paths = tree.tree.filter((entry) => entry.type === "blob").map((entry) => entry.path);
  const repoUrl = repoKey({ owner: payload.owner, repo: payload.repo });
  const data = { paths, headSha: tree.sha, truncated: tree.truncated, fetchedAt: new Date() };
  await prisma.repositoryFileList.upsert({ where: { repoUrl }, update: data, create: { repoUrl, ...data } });
}
