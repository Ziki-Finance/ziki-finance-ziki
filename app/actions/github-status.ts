"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { organisationAccessFor } from "@/lib/organisation-access";
import { consumeRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { addCommentAction } from "@/app/actions/issues";
import { GitHubError, githubClientFor } from "@/lib/github/client";
import { mergePullRequest, rerunFailedChecks, updateBranch } from "@/lib/github/pull-request-actions";
import { parsePullRequestUrl } from "@/lib/github/pull-request-url";
import { installationIdForPullRequest, PROJECT_REPOSITORIES_SELECT } from "@/lib/github/project-repositories";
import { githubStatusPowers, type GitHubStatusPowers } from "@/lib/github/status-access";
import { syncPullRequestStatus } from "@/lib/github/sync";
import { activeIn, activeLevels, levelIn } from "@/lib/agents/active-in";

/**
 * The issue page's GitHub panel (#github-status): read the pull request on
 * GitHub again, fix what Ziki can fix there (update the branch, re-run failed
 * checks, merge). lib/github/status-access.ts says who may do each.
 */

export type GitHubActionResult = { ok: true; message: string } | { ok: false; error: string };

const GITHUB_ACTION_LIMIT = { max: 12, windowMs: 60_000 };

async function load(bugId: unknown) {
  if (typeof bugId !== "string" || !bugId) return null;
  const user = await requireUser();
  const bug = await prisma.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: {
      id: true,
      number: true,
      title: true,
      organisationId: true,
      projectId: true,
      status: true,
      reporterId: true,
      beneficiaryUserId: true,
      pullRequestUrl: true,
      project: { select: { slug: true, repoUrl: true, githubInstallationId: true, ...PROJECT_REPOSITORIES_SELECT } },
    },
  });
  if (!bug) return null;
  const [access, agents] = await Promise.all([
    organisationAccessFor(user.id, bug.organisationId, user.role),
    prisma.agent.findMany({ where: { ...activeIn(bug.organisationId), ownerUserId: user.id, revokedAt: null }, select: { activations: activeLevels } }),
  ]);
  const powers = githubStatusPowers({
    member: Boolean(access.membershipRole),
    admin: access.admin,
    ownsIssue: bug.reporterId === user.id || bug.beneficiaryUserId === user.id,
    agentLevels: agents.map((agent) => levelIn(agent, bug.organisationId)),
  });
  return { user, bug, powers };
}

type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

async function guard(bugId: unknown, power: keyof GitHubStatusPowers): Promise<Loaded | GitHubActionResult> {
  const loaded = await load(bugId);
  if (!loaded) return { ok: false, error: "Issue not found." };
  if (!loaded.powers[power]) {
    return {
      ok: false,
      error: power === "merge"
        ? "Only an organisation admin, or someone whose merger agent works here, can merge from Ziki."
        : "Only an organisation admin, the person this issue is for, or someone whose manager or merger agent works here can do that.",
    };
  }
  if (power !== "refresh") {
    const limit = await consumeRateLimit(`github-action:${loaded.user.id}`, GITHUB_ACTION_LIMIT);
    if (!limit.allowed) return { ok: false, error: RATE_LIMIT_MESSAGE };
  }
  return loaded;
}

const isResult = (value: Loaded | GitHubActionResult): value is GitHubActionResult => "ok" in value;

function refresh() {
  revalidatePath("/[org]/[project]", "layout");
}

function failure(error: unknown): GitHubActionResult {
  if (error instanceof GitHubError) return { ok: false, error: error.message };
  console.error("[github-status] action failed", error);
  return { ok: false, error: "Something went wrong talking to GitHub. Try again." };
}

/** Read the pull request on GitHub again now. */
export async function refreshGitHubStatusAction(bugId: string): Promise<GitHubActionResult> {
  const loaded = await guard(bugId, "refresh");
  if (isResult(loaded)) return loaded;
  const result = await syncPullRequestStatus(loaded.bug.id, { actorUserId: loaded.user.id });
  refresh();
  if (!result.ok) return { ok: false, error: result.message };
  return { ok: true, message: result.status.diagnosis.headline };
}

/** Read fresh, so every write acts on what GitHub says now. */
async function freshRead(loaded: Loaded) {
  const result = await syncPullRequestStatus(loaded.bug.id, { actorUserId: loaded.user.id });
  if (!result.ok) throw new GitHubError(409, result.message);
  const ref = parsePullRequestUrl(result.status.pullRequestUrl);
  if (!ref) throw new GitHubError(409, "The linked pull request isn't a GitHub pull request address.");
  // The connection of the repository the pull request is in (#2), else the project's.
  const client = await githubClientFor({ githubInstallationId: installationIdForPullRequest(loaded.bug.project, result.status.pullRequestUrl) });
  if (!client.canWrite) {
    throw new GitHubError(401, "Ziki can read this repository but can't change it. Connect the project's GitHub App (project settings), or set GITHUB_TOKEN.");
  }
  return { status: result.status, ref, client };
}

async function note(loaded: Loaded, body: string) {
  const data = new FormData();
  data.set("body", body);
  await addCommentAction(loaded.bug.id, data);
}

/** GitHub's "Update branch": bring the base branch into the pull request branch. */
export async function updatePullRequestBranchAction(bugId: string): Promise<GitHubActionResult> {
  const loaded = await guard(bugId, "act");
  if (isResult(loaded)) return loaded;
  try {
    const { status, ref, client } = await freshRead(loaded);
    if (!status.diagnosis.blockers.some((blocker) => blocker.actions.includes("update_branch"))) {
      return { ok: false, error: "The branch doesn't need updating (or has conflicts the fixer must resolve)." };
    }
    await updateBranch(client, ref, status.snapshot.headSha!);
    await syncPullRequestStatus(loaded.bug.id, { actorUserId: loaded.user.id });
    await note(loaded, `Updated the pull request branch with ${status.snapshot.baseRef ?? "its base branch"} from Ziki. The checks run again on the new commit.`);
    refresh();
    return { ok: true, message: "GitHub is updating the branch. The checks will run again; Ziki picks up the result." };
  } catch (error) {
    return failure(error);
  }
}

/** Re-run the failed GitHub Actions jobs on the head commit. */
export async function rerunFailedChecksAction(bugId: string): Promise<GitHubActionResult> {
  const loaded = await guard(bugId, "act");
  if (isResult(loaded)) return loaded;
  try {
    const { status, ref, client } = await freshRead(loaded);
    const restarted = await rerunFailedChecks(client, ref, status.snapshot);
    await syncPullRequestStatus(loaded.bug.id, { actorUserId: loaded.user.id });
    refresh();
    return { ok: true, message: `Re-running ${restarted} failed ${restarted === 1 ? "run" : "runs"}. If it fails again, send it back to the fixer.` };
  } catch (error) {
    return failure(error);
  }
}

/** Merge it on GitHub, when nothing is in the way. The issue goes Live once a manager agent resolves it. */
export async function mergePullRequestAction(bugId: string): Promise<GitHubActionResult> {
  const loaded = await guard(bugId, "merge");
  if (isResult(loaded)) return loaded;
  if (loaded.bug.status !== "merge") return { ok: false, error: "Only an issue in Merge can be merged from Ziki: it needs a manager's accept first." };
  try {
    const { status, ref, client } = await freshRead(loaded);
    if (!status.diagnosis.canMerge || !status.snapshot.headSha) return { ok: false, error: status.diagnosis.headline };
    const merged = await mergePullRequest(client, ref, { headSha: status.snapshot.headSha, title: status.snapshot.title, issueNumber: loaded.bug.number });
    await syncPullRequestStatus(loaded.bug.id, { actorUserId: loaded.user.id });
    await note(loaded, `Merged pull request #${ref.number} on GitHub from Ziki (${merged.method}, ${merged.sha.slice(0, 7)}). A manager agent resolves it to make it Live and pay the points.`);
    refresh();
    return { ok: true, message: `Merged (${merged.method}). A manager agent resolves it next.` };
  } catch (error) {
    return failure(error);
  }
}

