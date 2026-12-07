import "server-only";
import type { Substatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enqueue } from "@/lib/jobs/queue";
import { githubClientFor } from "@/lib/github/client";
import { syncPullRequestStatus } from "@/lib/github/sync";
import { closedPullRequestMove } from "@/lib/github/apply";
import { installationIdForPullRequest, PROJECT_REPOSITORIES_SELECT } from "@/lib/github/project-repositories";
import { parsePullRequestUrl, type PullRequestRef } from "@/lib/github/pull-request-url";

/**
 * The sweep (docs/plans/github-pull-request-sync.md, section 5): every linked pull request is read about three times a
 * day, planned per GitHub App installation, so whatever a webhook missed is caught within hours.
 *
 * - `scheduleGitHubSweeps` (each minute, from the background loop) queues one `github.sweep` job per installation per
 *   8-hour window. Each installation's window starts at its own offset, so the load stays flat.
 * - `sweepInstallation` reads that installation's linked pull requests 100 at a time with one GraphQL query each.
 *   Only a pull request that changed since Ziki's last read, or that is closed while still linked to work not yet
 *   delivered (`needsFullRead`), is read in full (`syncPullRequestStatus`, which applies the one rule); the rest just
 *   record that they were checked.
 *
 * Projects without an installation aren't swept: Ziki can't read them, and agents check them instead.
 */

export const SWEEP_EVERY_MS = 8 * 60 * 60_000;
const BATCH = 100;

/** The steps whose pull request may still change on GitHub: everything but closed and finished Live work. */
export const SWEPT_SUBSTATUSES: readonly Substatus[] = [
  "requires_confirmation", "open", "in_progress", "requires_review", "accepted",
  "ready_to_merge", "error", "awaiting_release", "on_dev", "on_staging", "merged_broken",
];

/** The 8-hour window an installation is in now, offset by its id so installations don't all sweep at once. Pure. */
export function sweepWindow(installationId: string, now: number = Date.now()): number {
  let hash = 0;
  for (const char of installationId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return Math.floor((now + (hash % SWEEP_EVERY_MS)) / SWEEP_EVERY_MS);
}

/** Queue a sweep for every installation a project stores, once per window. Returns how many were queued. */
export async function scheduleGitHubSweeps(now: number = Date.now()): Promise<number> {
  const [projects, repositories] = await Promise.all([
    prisma.project.findMany({ where: { githubInstallationId: { not: null }, archivedAt: null }, select: { githubInstallationId: true } }),
    prisma.projectRepository.findMany({ where: { githubInstallationId: { not: null } }, select: { githubInstallationId: true } }),
  ]);
  const ids = new Set([...projects, ...repositories].map((row) => row.githubInstallationId!).filter(Boolean));
  let queued = 0;
  for (const id of ids) {
    if (await enqueue("github.sweep", `${id}:${sweepWindow(id, now)}`, { installationId: id })) queued++;
  }
  return queued;
}

/** What GitHub says now, as far as deciding whether a full read is needed. */
export type LivePullRequest = { state: "open" | "closed" | "merged" | "not_found"; headSha: string | null; mergeable: boolean | null; checks: "passing" | "failing" | "pending" | "none" };
/** What Ziki's last read recorded. */
export type StoredPullRequest = { state: string; headSha: string | null; mergeable: boolean | null; checks: string | null } | null;

/**
 * Whether the pull request needs a full read, which applies the one rule (lib/github/apply.ts): it changed since Ziki's
 * last read, or it is closed while still linked to work not yet delivered. The second catches links that were already
 * closed when the rule first shipped, which never change again. Pure: tested on its own.
 */
export function needsFullRead(stored: StoredPullRequest, live: LivePullRequest, substatus: Substatus): boolean {
  return pullRequestChanged(stored, live) || (live.state === "closed" && closedPullRequestMove(substatus) !== null);
}

/** Whether the pull request changed since Ziki's last read. Pure: tested on its own. */
export function pullRequestChanged(stored: StoredPullRequest, live: LivePullRequest): boolean {
  if (!stored) return true;
  if (stored.state !== live.state) return true;
  if (live.state !== "open") return false;
  if ((stored.headSha ?? null) !== live.headSha) return true;
  if ((stored.checks ?? "none") !== live.checks) return true;
  return stored.mergeable !== null && live.mergeable !== null && stored.mergeable !== live.mergeable;
}

type GraphPullRequest = {
  state: "OPEN" | "CLOSED" | "MERGED";
  headRefOid: string | null;
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] };
} | null;

/** GitHub's GraphQL answer for one pull request, in the terms Ziki stores. Pure: tested on its own. */
export function livePullRequest(node: GraphPullRequest): LivePullRequest {
  if (!node) return { state: "not_found", headSha: null, mergeable: null, checks: "none" };
  const rollup = node.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null;
  const checks = rollup === "SUCCESS" ? "passing" : rollup === "FAILURE" || rollup === "ERROR" ? "failing" : rollup ? "pending" : "none";
  return {
    state: node.state === "MERGED" ? "merged" : node.state === "CLOSED" ? "closed" : "open",
    headSha: node.headRefOid,
    mergeable: node.mergeable === "MERGEABLE" ? true : node.mergeable === "CONFLICTING" ? false : null,
    checks,
  };
}

const PULL_FIELDS = "state headRefOid mergeable commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }";

/** One GraphQL query for up to 100 pull requests, grouped by repository. */
async function readBatch(client: Awaited<ReturnType<typeof githubClientFor>>, refs: PullRequestRef[]): Promise<Map<string, LivePullRequest>> {
  const repos = new Map<string, PullRequestRef[]>();
  for (const ref of refs) {
    const key = `${ref.owner}/${ref.repo}`.toLowerCase();
    repos.set(key, [...(repos.get(key) ?? []), ref]);
  }
  const parts: string[] = [];
  const aliases: { alias: string; repo: number; pull: number; ref: PullRequestRef }[] = [];
  [...repos.values()].forEach((pulls, repoIndex) => {
    const owner = JSON.stringify(pulls[0].owner);
    const name = JSON.stringify(pulls[0].repo);
    parts.push(`r${repoIndex}: repository(owner: ${owner}, name: ${name}) { ${pulls.map((ref, pullIndex) => {
      aliases.push({ alias: `p${pullIndex}`, repo: repoIndex, pull: pullIndex, ref });
      return `p${pullIndex}: pullRequest(number: ${ref.number}) { ${PULL_FIELDS} }`;
    }).join(" ")} }`);
  });
  const data = await client.graphql<Record<string, Record<string, GraphPullRequest> | null>>(`query { ${parts.join(" ")} }`);
  const live = new Map<string, LivePullRequest>();
  for (const entry of aliases) {
    // No repository means Ziki can't see it (private, or the installation doesn't include it): the pull request's
    // state is unknown, not missing, so it is left for a full read to explain.
    if (!data[`r${entry.repo}`]) continue;
    live.set(`${entry.ref.owner}/${entry.ref.repo}#${entry.ref.number}`.toLowerCase(), livePullRequest(data[`r${entry.repo}`]?.[entry.alias] ?? null));
  }
  return live;
}

/** Sweep one installation's linked pull requests. Throws when GitHub can't be read, so the job runs again later. */
export async function sweepInstallation(installationId: string): Promise<{ read: number; changed: number }> {
  const bugs = await prisma.bug.findMany({
    where: {
      isDeleted: false,
      pullRequestUrl: { not: null },
      substatus: { in: [...SWEPT_SUBSTATUSES] },
      project: { OR: [{ githubInstallationId: installationId }, { repositories: { some: { githubInstallationId: installationId } } }] },
    },
    select: { id: true, substatus: true, pullRequestUrl: true, project: { select: { repoUrl: true, githubInstallationId: true, ...PROJECT_REPOSITORIES_SELECT } } },
  });
  const mine = bugs.flatMap((bug) => {
    const ref = parsePullRequestUrl(bug.pullRequestUrl);
    return ref && installationIdForPullRequest(bug.project, bug.pullRequestUrl) === installationId ? [{ id: bug.id, substatus: bug.substatus, url: bug.pullRequestUrl!, ref }] : [];
  });
  if (mine.length === 0) return { read: 0, changed: 0 };

  const client = await githubClientFor({ githubInstallationId: installationId });
  const latest = await prisma.pullRequestReport.findMany({
    where: { bugId: { in: mine.map((bug) => bug.id) }, source: "ziki" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    distinct: ["bugId"],
    select: { id: true, bugId: true, pullRequestUrl: true, state: true, headSha: true, mergeable: true, checks: true },
  });
  const stored = new Map(latest.map((report) => [report.bugId, report]));

  let changed = 0;
  for (let start = 0; start < mine.length; start += BATCH) {
    const batch = mine.slice(start, start + BATCH);
    const live = await readBatch(client, batch.map((bug) => bug.ref));
    const unchanged: string[] = [];
    for (const bug of batch) {
      const now = live.get(`${bug.ref.owner}/${bug.ref.repo}#${bug.ref.number}`.toLowerCase());
      if (!now) continue;
      const report = stored.get(bug.id);
      const last = report && report.pullRequestUrl === bug.url ? report : null;
      if (needsFullRead(last, now, bug.substatus)) {
        changed++;
        const result = await syncPullRequestStatus(bug.id);
        if (!result.ok && result.error === "github") throw new Error(`GitHub couldn't be read for ${bug.url}: ${result.message}`);
      } else if (last) {
        unchanged.push(last.id);
      }
    }
    if (unchanged.length) await prisma.pullRequestReport.updateMany({ where: { id: { in: unchanged } }, data: { checkedAt: new Date() } });
  }
  return { read: mine.length, changed };
}
