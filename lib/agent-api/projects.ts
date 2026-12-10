import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { prisma } from "@/lib/prisma";
import { agentApiUrl } from "@/lib/site-url";
import { projectPath, projectRef } from "@/lib/project-paths";
import { IssueApiError } from "@/lib/agent-api/errors";
import { getPlatformRewardConfig } from "@/lib/rewards/platform";
import { parseProjectRewardConfig, projectDefaultsFromPlatform, type ProjectRewardConfig } from "@/lib/rewards/config";
import { workflowFor } from "@/lib/workflow";
import { effectiveHumanApprovalRules } from "@/lib/human-approval-defaults";
import type { Prisma } from "@prisma/client";

/**
 * Project discovery (#607): no issue route can be called without a
 * `projectId`, and until now nothing told an agent which projects exist or
 * what each is for. `Project.goal`, `repoUrl` and `stagingUrl` are the lead's
 * brief; each project's workflow numbers expose the gates it enforces so an
 * agent can set expectations.
 *
 * `repositories` (#2) lists every repository a fix can be in: the main one
 * (`repoUrl`, kept for older agents) first, then the project's others.
 *
 * `githubInstallationId` (the project's and each repository's) is deliberately
 * not selected — it is deployment configuration, not agent-visible data.
 */
const projectSelect = {
  id: true, slug: true, name: true, goal: true, humanApprovalRules: true, repoUrl: true, stagingUrl: true, rewardConfig: true,
  workflow: true,
  // #human-approval-gate: the organisation's rules and approvals count, under the project's own.
  organisation: { select: { name: true, humanApprovalRules: true, humanApprovalsNeeded: true } },
  repositories: {
    select: { url: true, label: true, branch: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.ProjectSelect;

/**
 * The rules agents judge human approval against (#human-approval-gate): the defaults, the organisation's and the
 * project's, each on its own and together (`text`), labelled by source.
 */
function humanApprovalRulesOf(
  project: { name: string; humanApprovalRules: string | null },
  organisation: { name: string; humanApprovalRules: string | null },
) {
  return effectiveHumanApprovalRules({
    organisation: organisation.humanApprovalRules,
    organisationName: organisation.name,
    project: project.humanApprovalRules,
    projectName: project.name,
  });
}

/** The project's earning guidelines (#one-payment): what it values, shown to contributors. Issues pay nothing. */
function rewardRules(rewardConfig: unknown, base: ProjectRewardConfig) {
  return { guidelines: parseProjectRewardConfig(rewardConfig, base).guidelines };
}

type AgentRepository = { url: string; label: string | null; branch: string | null; main: boolean };

function agentRepositories(project: {
  repoUrl: string | null;
  repositories: { url: string; label: string | null; branch: string | null }[];
}): AgentRepository[] {
  const main = project.repoUrl ? [{ url: project.repoUrl, label: null, branch: null, main: true }] : [];
  return [...main, ...project.repositories.map((repository) => ({ ...repository, main: false }))];
}

/** The organisation's slug, the first segment of its projects' addresses (#project-urls). */
export async function organisationSlugOf(organisationId: string): Promise<string> {
  const organisation = await prisma.organisation.findUnique({ where: { id: organisationId }, select: { slug: true } });
  if (!organisation) throw new IssueApiError(404, "Organisation not found.");
  return organisation.slug;
}

export async function listAgentProjectSummaries(organisationId: string) {
  return prisma.project.findMany({
    where: { organisationId },
    orderBy: { slug: "asc" },
    select: { id: true, slug: true, name: true },
  });
}

/** Every project in the agent's organisation, with each project's goal and open-issue count. */
export async function listAgentProjects(organisationId: string) {
  const [projects, platform] = await Promise.all([
    prisma.project.findMany({
      where: { organisationId },
      orderBy: { slug: "asc" },
      select: projectSelect,
    }),
    getPlatformRewardConfig(prisma),
  ]);
  const orgSlug = await organisationSlugOf(organisationId);
  const base = projectDefaultsFromPlatform(platform);
  const openCounts = await prisma.bug.groupBy({
    by: ["projectId"],
    where: { organisationId, projectId: { in: projects.map((project) => project.id) }, ...PRODUCT_TRACK, isDeleted: false, substatus: "open" },
    _count: { _all: true },
  });
  const openByProject = new Map(openCounts.map((row) => [row.projectId, row._count._all]));
  // The dials each project works by, with the idea vote threshold and confirmations resolved (#workflow-gates).
  const workflows = new Map(await Promise.all(projects.map(async (project) => [project.id, await workflowFor(project.id)] as const)));
  return projects.map(({ organisation, ...project }) => ({
    ...project,
    humanApprovalRules: humanApprovalRulesOf(project, organisation),
    repositories: agentRepositories(project),
    workUrl: agentApiUrl(projectPath(projectRef(orgSlug, project.slug), "/work")),
    notesUrl: `/api/v1/projects/${project.id}/notes`,
    notesSectionsUrl: `/api/v1/projects/${project.id}/notes/sections`,
    notesCommentsUrl: `/api/v1/projects/${project.id}/notes/comments`,
    rewardRules: rewardRules(project.rewardConfig, base),
    workflow: workflows.get(project.id),
    openIssueCount: openByProject.get(project.id) ?? 0,
  }));
}

/** One project in the agent's organisation, by id or slug (#574); foreign projects are a 404, not a leak. */
export async function getAgentProject(organisationId: string, projectId: string) {
  const [project, platform] = await Promise.all([
    prisma.project.findFirst({
      where: { organisationId, OR: [{ id: projectId }, { slug: projectId }] },
      select: projectSelect,
    }),
    getPlatformRewardConfig(prisma),
  ]);
  if (!project) throw new IssueApiError(404, "Project not found.");
  const orgSlug = await organisationSlugOf(organisationId);
  const openIssueCount = await prisma.bug.count({
    where: { organisationId, projectId: project.id, ...PRODUCT_TRACK, isDeleted: false, substatus: "open" },
  });
  const { organisation, ...rest } = project;
  return {
    ...rest,
    humanApprovalRules: humanApprovalRulesOf(rest, organisation),
    repositories: agentRepositories(project),
    workUrl: agentApiUrl(projectPath(projectRef(orgSlug, project.slug), "/work")),
    notesUrl: `/api/v1/projects/${project.id}/notes`,
    notesSectionsUrl: `/api/v1/projects/${project.id}/notes/sections`,
    notesCommentsUrl: `/api/v1/projects/${project.id}/notes/comments`,
    rewardRules: rewardRules(rest.rewardConfig, projectDefaultsFromPlatform(platform)),
    workflow: await workflowFor(project.id),
    openIssueCount,
  };
}
