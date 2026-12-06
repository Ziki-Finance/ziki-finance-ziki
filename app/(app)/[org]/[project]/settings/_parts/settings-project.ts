import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project-route";
import { organisationAccessFor } from "@/lib/organisation-access";
import { refOf } from "@/lib/project-paths";

/** Whether the viewer may open a project's own settings tabs (admins) and Archive or delete (owners). */
export const settingsAccess = cache(async (org: string, slug: string) => {
  const context = await requireProject(org, slug);
  const owner = context.isOrgAdmin
    ? (await organisationAccessFor(context.user.id, context.organisationId, context.user.role)).membershipRole === "owner"
    : false;
  return { ...context, admin: context.isOrgAdmin, owner };
});

/**
 * A project's own settings tab (#project-settings): the project as its forms read it, for the organisation's admins
 * only (anyone else gets a 404). `ownerOnly` for Archive or delete.
 */
export async function settingsProject(org: string, slug: string, { ownerOnly = false }: { ownerOnly?: boolean } = {}) {
  const access = await settingsAccess(org, slug);
  if (!access.admin || (ownerOnly && !access.owner)) notFound();
  const project = await prisma.project.findUnique({
    where: { id: access.project.id },
    select: {
      id: true, slug: true, name: true, goal: true, repoUrl: true, stagingUrl: true, siteUrl: true, appStoreUrl: true, playStoreUrl: true, downloadUrl: true,
      visibility: true, isOpenForContributors: true, acceptsGuestIdeas: true, contributorGuidelines: true, humanApprovalRules: true,
      githubInstallationId: true, rewardConfig: true, workflow: true, archivedAt: true, organisation: { select: { slug: true, humanApprovalRules: true, humanApprovalsNeeded: true } },
      _count: { select: { bugs: true } },
      repositories: {
        select: { id: true, url: true, label: true, branch: true, githubInstallationId: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
  });
  if (!project) notFound();
  return { user: access.user, organisationId: access.organisationId, owner: access.owner, project, ref: refOf(project) };
}

/** Each tab's card: a panel with its heading and a line on what it holds. */
export const SETTINGS_CARD = "rounded-panel border border-zk-border bg-zk-surface p-6 flex flex-col gap-4";
