import "server-only";
import { prisma } from "@/lib/prisma";
import { githubClientFor, type GitHubClient } from "@/lib/github/client";
import { installationIdForPullRequest, PROJECT_REPOSITORIES_SELECT } from "@/lib/github/project-repositories";
import { parsePullRequestUrl } from "@/lib/github/pull-request-url";

/**
 * A pull request in a repository Ziki can't see (#github-status). GitHub answers 404, not 403, for a private
 * repository the caller has no access to, so Ziki asks about the repository itself before it calls a pull request
 * missing, and tells people the repository is private and how to connect Ziki's GitHub App to it.
 */
export type RepoAccessProblem = {
  /** `owner/repo`. */
  repo: string;
  owner: string;
  /** How Ziki reached GitHub for it: the project's GitHub App, the shared token, or nothing. */
  connection: GitHubClient["auth"];
};

const seen = new Map<string, { visible: boolean; at: number }>();
const SEEN_FOR_MS = 2 * 60_000;

/**
 * Whether Ziki can't see the repository of a project's pull request, for the issue page. One read of the
 * repository, remembered for a few minutes. Null when Ziki can see it, or when GitHub couldn't be asked.
 */
export async function pullRequestRepoAccess(projectId: string, pullRequestUrl: string): Promise<RepoAccessProblem | null> {
  const ref = parsePullRequestUrl(pullRequestUrl);
  if (!ref) return null;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { repoUrl: true, githubInstallationId: true, ...PROJECT_REPOSITORIES_SELECT },
  });
  if (!project) return null;
  try {
    const installationId = installationIdForPullRequest(project, pullRequestUrl);
    const client = await githubClientFor({ githubInstallationId: installationId });
    const key = `${installationId ?? client.auth}:${ref.owner}/${ref.repo}`.toLowerCase();
    const cached = seen.get(key);
    let visible = cached && Date.now() - cached.at < SEEN_FOR_MS ? cached.visible : null;
    if (visible === null) {
      visible = Boolean(await client.getOrNull<unknown>(`/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`));
      seen.set(key, { visible, at: Date.now() });
    }
    return visible ? null : { repo: `${ref.owner}/${ref.repo}`, owner: ref.owner, connection: client.auth };
  } catch {
    return null;
  }
}
