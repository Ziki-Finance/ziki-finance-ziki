import "server-only";
import { prisma } from "@/lib/prisma";
import { issuesForPullRequest, syncPullRequestStatus } from "@/lib/github/sync";
import { relinkReopenedPullRequest } from "@/lib/github/apply";

/**
 * One GitHub webhook event, applied by the `github.event` job (docs/plans/github-pull-request-sync.md, section 4).
 * The webhook only stores the event; this finds the issues it concerns and has Ziki read each pull request, which
 * applies the one rule (lib/github/apply.ts). Ziki reads the pull request itself rather than trusting the payload.
 */

/** The events Ziki acts on (the App subscribes to these; `ping` is answered and dropped). */
export const GITHUB_EVENTS = new Set(["pull_request", "pull_request_review", "check_run", "check_suite", "status"]);
/** One event never re-reads more than this many issues. */
const MAX_ISSUES = 20;

/** The part of a webhook payload Ziki keeps: enough to find the issues, nothing else. */
export type GitHubEventPayload = {
  repository?: { name?: string; owner?: { login?: string } };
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
  return {
    repository: repository ? { name: typeof repository.name === "string" ? repository.name : undefined, owner: owner ? { login: typeof owner.login === "string" ? owner.login : undefined } : undefined } : undefined,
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
