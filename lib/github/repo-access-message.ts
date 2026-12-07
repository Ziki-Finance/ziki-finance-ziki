import { GitHubError, type GitHubClient } from "@/lib/github/client";
import type { PullRequestRef } from "@/lib/github/pull-request-url";

/**
 * GitHub answers 404, not 403, for a private repository the caller can't see, so a missing pull request there
 * says nothing about the pull request (#github-status). This is what Ziki says instead.
 */
export const NO_ACCESS = "no_access";

/** Why Ziki can't see the repository, and how an owner or admin connects it. Agents read this through the API. */
export function noAccessMessage(ref: PullRequestRef, connection: GitHubClient["auth"]): string {
  const repo = `${ref.owner}/${ref.repo}`;
  const why = connection === "app"
    ? `the GitHub App connected to this project doesn't include ${repo}`
    : connection === "token"
      ? `this project has no GitHub App connected, and Ziki's shared token can't see ${repo}`
      : "this project has no GitHub App connected";
  return `${repo} is a private repository and Ziki can't see it, so it can't check pull request #${ref.number}: ${why}. `
    + `The pull request may be fine. To fix it, an owner or admin of the organisation opens Project settings › Code, `
    + `chooses Connect GitHub App, and installs Ziki's GitHub App on ${ref.owner} with access to ${ref.repo} (or all repositories).`;
}

export function noAccessError(ref: PullRequestRef, connection: GitHubClient["auth"]): GitHubError {
  return new GitHubError(404, noAccessMessage(ref, connection), undefined, NO_ACCESS);
}

