import "server-only";
import type { Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { issuesForPullRequest, syncPullRequestStatus } from "@/lib/github/sync";
import { relinkReopenedPullRequest } from "@/lib/github/apply";
import { queueFileListRead } from "@/lib/comment-quality";

/**
 * One GitHub webhook event, applied by the `github.event` job (docs/plans/github-pull-request-sync.md, section 4).
 * The webhook only stores the event; this finds the issues it concerns and has Ziki read each pull request, which
 * applies the one rule (lib/github/apply.ts). Ziki reads the pull request itself rather than trusting the payload.
 */

/** The events Ziki acts on (the App subscribes to these; `ping` is answered and dropped). */
export const GITHUB_EVENTS = new Set(["pull_request", "pull_request_review", "check_run", "check_suite", "status", "push"]);
/** One event never re-reads more than this many issues. */
const MAX_ISSUES = 20;

/** The part of a webhook payload Ziki keeps: enough to find the issues, nothing else. */
export type GitHubEventPayload = {
  repository?: { name?: string; owner?: { login?: string }; default_branch?: string };
  /** A push (#1655): the branch it went to, and the commits it brought. */
  ref?: string;
  after?: string;
  commits?: string[];
  action?: string;
  pull_request?: { number?: number; html_url?: string; head?: { sha?: string } };
  check_run?: { head_sha?: string; pull_requests?: { number: number }[] };
  check_suite?: { head_sha?: string; pull_requests?: { number: number }[] };
  sha?: string;
};

/** Trim a full payload to what Ziki keeps. Pure: tested on its own. */
export function trimEventPayload(raw: Record<string, unknown>): GitHubEventPayload {
  const pick = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : undefined);
  const repository = pick(raw.repository);
  const owner = pick(repository?.owner);
  const pull = pick(raw.pull_request);
  const head = pick(pull?.head);
  const run = (value: unknown) => {
    const object = pick(value);
    if (!object) return undefined;
    const pulls = Array.isArray(object.pull_requests) ? object.pull_requests : [];
    return {
      head_sha: typeof object.head_sha === "string" ? object.head_sha : undefined,
      pull_requests: pulls.flatMap((entry) => (typeof pick(entry)?.number === "number" ? [{ number: pick(entry)!.number as number }] : [])),
    };
  };
  const commits = Array.isArray(raw.commits)
    ? raw.commits.flatMap((commit) => (typeof pick(commit)?.id === "string" ? [pick(commit)!.id as string] : [])).slice(0, 100)
    : undefined;
  return {
    repository: repository
      ? {
          name: typeof repository.name === "string" ? repository.name : undefined,
          owner: owner ? { login: typeof owner.login === "string" ? owner.login : typeof owner.name === "string" ? owner.name : undefined } : undefined,
          ...(typeof repository.default_branch === "string" ? { default_branch: repository.default_branch } : {}),
        }
      : undefined,
    ...(typeof raw.ref === "string" ? { ref: raw.ref } : {}),
    ...(typeof raw.after === "string" ? { after: raw.after } : {}),
    ...(commits ? { commits } : {}),
    action: typeof raw.action === "string" ? raw.action : undefined,
    pull_request: pull
      ? { number: typeof pull.number === "number" ? pull.number : undefined, html_url: typeof pull.html_url === "string" ? pull.html_url : undefined, head: head ? { sha: typeof head.sha === "string" ? head.sha : undefined } : undefined }
      : undefined,
    check_run: run(raw.check_run),
    check_suite: run(raw.check_suite),
    sha: typeof raw.sha === "string" ? raw.sha : undefined,
  };
}

async function issuesFor(event: string, payload: GitHubEventPayload): Promise<string[]> {
  const owner = payload.repository?.owner?.login;
  const repo = payload.repository?.name;
  if (!owner || !repo) return [];
  const numbers = new Set<number>();
  const shas = new Set<string>();
  if (payload.pull_request?.number) numbers.add(payload.pull_request.number);
  for (const run of [payload.check_run, payload.check_suite]) {
    for (const pr of run?.pull_requests ?? []) numbers.add(pr.number);
    if (run?.head_sha) shas.add(run.head_sha);
  }
  if (event === "status" && payload.sha) shas.add(payload.sha);
  if (event === "push") {
    // #1670: the default branch moved, so its file list is read again (in the background).
    if (payload.repository?.default_branch && payload.ref === `refs/heads/${payload.repository.default_branch}`) {
      const installation = await prisma.project.findFirst({
        where: { repoUrl: { equals: `https://github.com/${owner}/${repo}`, mode: "insensitive" } },
        select: { githubInstallationId: true },
      });
      await queueFileListRead({ owner, repo }, installation?.githubInstallationId ?? null).catch(() => undefined);
    }
    return pushedIssues(owner, repo, payload);
  }

  const ids = new Set<string>();
  for (const number of numbers) for (const id of await issuesForPullRequest(owner, repo, number)) ids.add(id);
  // Pull requests from forks don't appear in check payloads: match the head commit.
  if (shas.size) {
    const rows = await prisma.bug.findMany({
      where: { isDeleted: false, pullRequestHeadSha: { in: [...shas] }, pullRequestUrl: { startsWith: `https://github.com/${owner}/${repo}/pull/`, mode: "insensitive" } },
      select: { id: true },
      take: MAX_ISSUES,
    });
    for (const row of rows) ids.add(row.id);
  }
  return [...ids].slice(0, MAX_ISSUES);
}

/** The steps a push to the default branch can finish: work waiting to merge, or stuck in Merge · Error. */
const MERGE_WAITING: Substatus[] = ["accepted", "ready_to_merge", "error", "awaiting_release", "requires_review"];

/**
 * #1655: a push to the default branch (a fast-forward, or a merge done outside GitHub's button) can land a linked
 * pull request's head without GitHub marking it merged. Re-read the issues waiting to merge in that repository whose
 * head came in with the push, or, when the push lists no commits, every one waiting to merge.
 */
async function pushedIssues(owner: string, repo: string, payload: GitHubEventPayload): Promise<string[]> {
  const branch = payload.repository?.default_branch;
  if (!branch || payload.ref !== `refs/heads/${branch}`) return [];
  const shas = [...new Set([...(payload.commits ?? []), ...(payload.after ? [payload.after] : [])])];
  const rows = await prisma.bug.findMany({
    where: {
      isDeleted: false,
      substatus: { in: MERGE_WAITING },
      pullRequestUrl: { startsWith: `https://github.com/${owner}/${repo}/pull/`, mode: "insensitive" },
      ...(payload.commits?.length ? { pullRequestHeadSha: { in: shas } } : {}),
    },
    select: { id: true },
    take: MAX_ISSUES,
  });
  return rows.map((row) => row.id);
}

/**
 * #1655, once: re-read every linked pull request whose issue waits to merge or is stuck in Merge · Error, so work
 * merged by a fast-forward or squash before Ziki looked for that is marked merged. Queued by a migration.
 */
export async function recheckMergeWaiting(): Promise<void> {
  const rows = await prisma.bug.findMany({
    where: { isDeleted: false, substatus: { in: MERGE_WAITING }, pullRequestUrl: { not: null } },
    select: { id: true },
    take: 500,
  });
  for (const row of rows) {
    const result = await syncPullRequestStatus(row.id);
    if (!result.ok && result.error === "github") console.warn("[github] recheck failed", row.id, result.message);
  }
}

/** Apply one stored event. Throws when GitHub couldn't be read, so the job runs again later. */
export async function applyGitHubEvent(event: string, payload: GitHubEventPayload): Promise<void> {
  // A reopened pull request comes back to the issues Ziki cleared it from when it closed.
  const reopenedUrl = event === "pull_request" && payload.action === "reopened" ? payload.pull_request?.html_url : undefined;
  const relinked = reopenedUrl ? await relinkReopenedPullRequest(reopenedUrl) : [];
  const ids = [...new Set([...relinked, ...(await issuesFor(event, payload))])];
  const failures: string[] = [];
  for (const id of ids) {
    const result = await syncPullRequestStatus(id);
    if (!result.ok && result.error === "github") failures.push(`${id}: ${result.message}`);
  }
  if (failures.length) throw new Error(`GitHub couldn't be read for ${failures.length} issue(s): ${failures.join("; ")}`);
}
