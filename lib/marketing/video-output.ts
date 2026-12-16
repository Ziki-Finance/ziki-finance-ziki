import "server-only";
import { prisma } from "@/lib/prisma";
import { BASE_PATH } from "@/lib/base-path";
import { categoryViewerFor, canSeeType } from "@/lib/category-access";
import { issuePath } from "@/lib/issue-ref";
import { substatusLabel } from "@/lib/labels";
import { duplicatesWhere } from "@/lib/duplicates";
import type { ProjectContext } from "@/lib/project-route";
import { isPlayableVideoUrl, type VideoOutput } from "./video";

/** A video preview is real delivered work. Only files named in the latest delivery's activity are shown;
 * references uploaded with the task and superseded revisions are not mistaken for generated video. */
export async function readVideoOutputs(context: ProjectContext, asset: { id: string; typeId: string; url: string | null; name: string }): Promise<VideoOutput[]> {
  const { organisationId, project, user } = context;
  if (!canSeeType(await categoryViewerFor(user, organisationId), asset.typeId)) return [];
  const rows = await prisma.bug.findMany({
    where: { organisationId, projectId: project.id, assetId: asset.id, track: "marketing", isDeleted: false, ...duplicatesWhere(false) },
    select: {
      id: true, number: true, title: true, substatus: true,
      deliveries: { orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 1, select: { id: true, deliverableUrls: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: 200,
  });
  const deliveries = rows.flatMap((row) => row.deliveries.map((delivery) => ({ row, delivery })));
  const activities = deliveries.length ? await prisma.bugActivity.findMany({
    where: { OR: deliveries.map(({ row, delivery }) => ({ bugId: row.id, type: "status_changed" as const, metadata: { path: ["deliveryId"], equals: delivery.id } })) },
    select: { bugId: true, metadata: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  }) : [];
  const idsByBug = new Map<string, string[]>();
  for (const item of activities) {
    if (idsByBug.has(item.bugId)) continue;
    const meta = item.metadata;
    const ids = meta && typeof meta === "object" && !Array.isArray(meta) ? meta.attachmentIds : null;
    idsByBug.set(item.bugId, Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  }
  const fileIds = [...idsByBug.values()].flat();
  const files = fileIds.length ? await prisma.attachment.findMany({
    where: { id: { in: fileIds }, organisationId, bugId: { in: rows.map((row) => row.id) }, contentType: { startsWith: "video/" } },
    select: { id: true, filename: true, bugId: true },
  }) : [];
  const result: VideoOutput[] = [];
  for (const { row, delivery } of deliveries) {
    const href = issuePath(project.ref, row.number);
    const status = substatusLabel[row.substatus];
    for (const file of files) {
      if (file.bugId === row.id && idsByBug.get(row.id)?.includes(file.id)) result.push({ key: file.id, url: `${BASE_PATH}/api/attachments/${file.id}`, name: file.filename, taskHref: href, status });
    }
    for (const url of delivery.deliverableUrls.filter(isPlayableVideoUrl)) {
      if (!result.some((output) => output.url === url)) result.push({ key: `${delivery.id}:${url}`, url, name: row.title, taskHref: href, status });
    }
  }
  if (isPlayableVideoUrl(asset.url) && !result.some((output) => output.url === asset.url)) {
    result.push({ key: "asset-url", url: asset.url!, name: asset.name, taskHref: null, status: "Asset video" });
  }
  return result;
}
