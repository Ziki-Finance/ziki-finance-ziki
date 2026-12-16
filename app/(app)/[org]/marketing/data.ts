import "server-only";
import { averageCompletion, HOME_GROUPS, type HomeTaskItem, type MarketingAssets } from "@/components/marketing/home/model";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { duplicatesWhere } from "@/lib/duplicates";
import { formatIssueNumber } from "@/lib/issue-number";
import { issueHref } from "@/lib/issue-ref";
import { substatusLabel } from "@/lib/labels";
import { assetWhere } from "@/lib/marketing/asset-slug";
import { MARKETING_TRACK } from "@/lib/marketing/track";
import { isVideoType, type VideoOutput } from "@/lib/marketing/video";
import { readVideoOutputs } from "@/lib/marketing/video-output";
import { prisma } from "@/lib/prisma";
import type { ProjectContext } from "@/lib/project-route";

/**
 * The Marketing page's assets menu (#marketing-assets): the organisation's active marketing task types and every
 * asset of theirs, by name. The work itself is the Marketing task list, the Overview's list on the marketing track.
 */
export async function readMarketingAssets({ organisationId, project, user }: ProjectContext): Promise<MarketingAssets> {
  const types = await prisma.issueType.findMany({
    where: { organisationId, ...MARKETING_TRACK, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  if (types.length === 0) return { types, assets: [] };
  const rows = await prisma.marketingAsset.findMany({
    where: { organisationId, typeId: { in: types.map((type) => type.id) } },
    orderBy: { name: "asc" },
    select: { id: true, slug: true, name: true, url: true, typeId: true, score: true, scoreNote: true, updatedAt: true, createdAt: true, isFolder: true, parentId: true, completion: true, completionNote: true },
  });
  // How much work is still open on each, for its status.
  const open = rows.length
    ? await prisma.bug.groupBy({
        by: ["assetId"],
        where: { organisationId, assetId: { in: rows.map((row) => row.id) }, isDeleted: false, status: { in: [...OPEN_WORK] }, ...duplicatesWhere(false) },
        _count: { _all: true },
      })
    : [];
  const openOf = new Map(open.map((row) => [row.assetId, row._count._all]));
  const video = types.some((type) => isVideoType(type.name))
    ? await Promise.all([
        prisma.projectBrief.findUnique({ where: { projectId: project.id }, select: { videoGuidelines: true } }),
        isAdminOfOrganisation(user, organisationId),
      ])
    : null;
  return { types, assets: rows.map((row) => ({ ...row, openWork: openOf.get(row.id) ?? 0 })), ...(video ? { videoGuidelines: { value: video[0]?.videoGuidelines ?? "", canManage: video[1] } } : {}) };
}

/** A folder's sub-asset (#asset-folders) as its page lists it: how complete it is and how much work is open on it. */
export type MarketingSubAsset = {
  id: string; slug: string; name: string; url: string | null; completion: number | null; completionNote: string | null; score: number | null; openWork: number;
};

/**
 * One asset's page (#marketing-assets): the asset, its type, the folder it is in, and all the work on it, newest
 * first. A folder's page also lists its sub-assets.
 */
export type MarketingAssetPage = {
  asset: {
    id: string; slug: string; name: string; url: string | null; typeId: string; typeName: string; score: number | null; scoreNote: string | null; scoredAt: Date | null;
    isFolder: boolean;
    /** #asset-completion: how complete it is, as Ziki's LLM judged it; a folder's is its sub-assets' average. */
    completion: number | null; completionNote: string | null; completionRatedAt: Date | null;
    parent: { id: string; slug: string; name: string } | null;
  };
  children: MarketingSubAsset[];
  videoOutputs: VideoOutput[];
  items: (HomeTaskItem & { groupKey: string; groupHeading: string })[];
};

/** Work still to do: not live and not closed. */
const OPEN_WORK = ["open", "in_progress", "done"] as const;

export async function readMarketingAsset(context: ProjectContext, ref: string): Promise<MarketingAssetPage | null> {
  const { organisationId } = context;
  // By its slug (#asset-slugs), or by its id from a link made before slugs.
  const asset = await prisma.marketingAsset.findFirst({
    where: assetWhere(organisationId, ref),
    select: {
      id: true, slug: true, name: true, url: true, typeId: true, score: true, scoreNote: true, scoredAt: true, type: { select: { name: true } },
      isFolder: true, completion: true, completionNote: true, completionRatedAt: true, parent: { select: { id: true, slug: true, name: true } },
    },
  });
  if (!asset) return null;
  const assetId = asset.id;
  const childRows = asset.isFolder
    ? await prisma.marketingAsset.findMany({
        where: { organisationId, parentId: asset.id },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, slug: true, name: true, url: true, completion: true, completionNote: true, score: true },
      })
    : [];
  const openCounts = childRows.length
    ? await prisma.bug.groupBy({
        by: ["assetId"],
        where: { organisationId, assetId: { in: childRows.map((child) => child.id) }, isDeleted: false, status: { in: [...OPEN_WORK] }, ...duplicatesWhere(false) },
        _count: { _all: true },
      })
    : [];
  const children: MarketingSubAsset[] = childRows.map((child) => ({
    ...child,
    openWork: openCounts.find((row) => row.assetId === child.id)?._count._all ?? 0,
  }));
  const heading = (key: string) => HOME_GROUPS.find((group) => group.key === key)?.heading ?? key;
  const [bugs] = await Promise.all([
    prisma.bug.findMany({
      where: { organisationId, assetId, isDeleted: false, ...MARKETING_TRACK, ...duplicatesWhere(false) },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 200,
      select: {
        id: true, number: true, title: true, status: true, substatus: true, updatedAt: true,
        reporter: { select: { name: true } },
        project: { select: { slug: true, organisation: { select: { slug: true } } } },
        claims: { where: { status: "active", releasedAt: null }, orderBy: { createdAt: "desc" }, take: 1, select: { agent: { select: { name: true } } } },
        deliveries: { orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 1, select: { agent: { select: { name: true } } } },
      },
    }),
  ]);
  const items = [
    ...bugs.map((row) => ({
      // The substate under the title only when it says more than the status pill ("Open · Open" said nothing).
      id: row.id, title: row.title, href: issueHref(row), label: sameWords(substatusLabel[row.substatus], heading(row.status)) ? "" : substatusLabel[row.substatus],
      // Who has it: the agent working on it or that delivered it, else the person who asked for it.
      agentName: row.claims[0]?.agent.name ?? row.deliveries[0]?.agent.name ?? row.reporter.name ?? null, updatedAt: row.updatedAt,
      ref: formatIssueNumber(row.number), assetId, typeName: asset.type.name, groupKey: row.status, groupHeading: heading(row.status),
    })),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  return {
    asset: {
      id: asset.id, slug: asset.slug, name: asset.name, url: asset.url, typeId: asset.typeId, typeName: asset.type.name, score: asset.score, scoreNote: asset.scoreNote, scoredAt: asset.scoredAt,
      isFolder: asset.isFolder,
      completion: asset.isFolder ? averageCompletion(childRows.map((child) => ({ isFolder: false, completion: child.completion }))) : asset.completion,
      completionNote: asset.isFolder ? (childRows.length ? `The average of the ${childRows.length} in it.` : "Nothing in it yet.") : asset.completionNote,
      completionRatedAt: asset.isFolder ? null : asset.completionRatedAt,
      parent: asset.parent,
    },
    children,
    videoOutputs: !asset.isFolder && isVideoType(asset.type.name) ? await readVideoOutputs(context, asset) : [],
    items,
  };
}

const sameWords = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
