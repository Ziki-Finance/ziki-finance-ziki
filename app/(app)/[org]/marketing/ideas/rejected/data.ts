import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ProjectContext } from "@/lib/project-route";
import { closedLabel } from "@/lib/close-reasons";
import { calculatePagination } from "@/lib/pagination";
import type { RejectedIdea, RejectedIdeasResult } from "@/components/marketing/rejected-ideas/model";

/** Close reasons that mean a ticket was turned down or found not needed before any work (#one-ticket). */
const NOT_NEEDED = ["rejected", "invalid", "wrong_project", "superseded", "already_implemented", "duplicate", "not_planned", "withdrawn"];

/**
 * Marketing tickets turned down or closed as not needed, as the product Feedback > Rejected list reads them. The
 * caller resolves access with requireProject first; every read stays inside that organisation and project and only
 * reads the marketing track.
 */
export async function readRejectedIdeas(
  { project, organisationId }: ProjectContext,
  page?: string | string[] | number,
): Promise<RejectedIdeasResult> {
  const where = {
    organisationId,
    projectId: project.id,
    isDeleted: false,
    track: "marketing",
    status: "closed",
    closeReason: { in: NOT_NEEDED },
  } satisfies Prisma.BugWhereInput;

  const total = await prisma.bug.count({ where });
  const pagination = calculatePagination({ page, totalCount: total });
  const rows = await prisma.bug.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    skip: pagination.skip,
    take: pagination.take,
    select: {
      id: true,
      number: true,
      title: true,
      summary: true,
      rationale: true,
      createdAt: true,
      closeReason: true,
      closeEvidence: true,
      closedAt: true,
      type: { select: { name: true } },
      reporter: { select: { name: true } },
      // #jev-review: who rejected it in review, when people did.
      reviews: { where: { decision: "reject" }, take: 1, select: { note: true, reviewer: { select: { name: true } } } },
    },
  });

  const items: RejectedIdea[] = rows.map((row) => {
    const rejected = row.closeReason === "rejected";
    return {
      id: row.id,
      number: row.number,
      title: row.title,
      summary: row.summary,
      rationale: row.rationale,
      typeName: row.type?.name ?? null,
      reporterName: row.reporter?.name ?? null,
      createdAt: row.createdAt,
      rejectReason: rejected ? row.reviews[0]?.note ?? row.closeEvidence : null,
      status: rejected ? "rejected" : "archived",
      rejectedAt: rejected ? row.closedAt : null,
      rejectedBy: rejected ? row.reviews[0]?.reviewer.name ?? "the owner" : null,
      archivedAt: rejected ? null : row.closedAt,
      archivedBy: rejected ? null : row.closeReason === "withdrawn" ? "its owner" : "an agent",
      archiveReason: rejected ? null : [closedLabel(row.closeReason), row.closeEvidence].filter(Boolean).join(": "),
    };
  });

  return {
    ok: true,
    items,
    total,
    page: pagination.page,
    totalPages: pagination.totalPages,
    from: pagination.from,
    to: pagination.to,
  };
}
