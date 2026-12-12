import type { Prisma, Status, Substatus, TicketGrouping } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { issueIdFor } from "@/lib/issue-ref";
import { issueAccessWhere, type CategoryViewer } from "@/lib/category-access";
import { formatIssueNumber } from "@/lib/issue-number";
import { refOf, type ProjectRef } from "@/lib/project-paths";

/**
 * Parent tickets (#1501). Any ticket can sit under another ticket of its organisation, in any project, and nesting
 * has no limit: an Epic holds Features, a Feature holds tickets, and so on down. A ticket is never its own ancestor.
 * A ticket that holds others can be named a Feature or an Epic, which shows as a tag. People set both from the
 * ticket page (Set parent, Name as); agents with `POST /api/v1/issues/{id}/parent`.
 */

/** Nested counts and cross-project links must obey the same visibility rules as the tickets themselves. */
export function familyVisibility(organisationId: string, viewer: CategoryViewer, agentId?: string): Prisma.BugWhereInput {
  return {
    organisationId, isDeleted: false, ...issueAccessWhere(viewer),
    ...(agentId ? { project: { agentRemovals: { none: { agentId } } } } : {}),
  };
}

export type FamilyTicket = {
  id: string;
  number: number;
  title: string;
  status: Status;
  substatus: Substatus;
  grouping: TicketGrouping | null;
  projectRef: ProjectRef;
  projectName: string;
  /** How many tickets sit directly under it. */
  childCount: number;
};

const familySelect = (visible: Prisma.BugWhereInput) => ({
  id: true,
  number: true,
  title: true,
  status: true,
  substatus: true,
  grouping: true,
  parentId: true,
  project: { select: { name: true, slug: true, organisation: { select: { slug: true } } } },
  _count: { select: { children: { where: visible } } },
} satisfies Prisma.BugSelect);

type FamilyRow = Prisma.BugGetPayload<{ select: ReturnType<typeof familySelect> }>;

function toFamilyTicket(row: FamilyRow): FamilyTicket {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    status: row.status,
    substatus: row.substatus,
    grouping: row.grouping,
    projectRef: refOf(row.project),
    projectName: row.project.name,
    childCount: row._count.children,
  };
}

/** UNION stops even on a pre-existing loop. Check the entire chain, including hidden links, before a move.
 * Only IDs are read here. Ticket details and counts always go through the visibility filter. */
async function ancestorIds(db: Prisma.TransactionClient, start: string) {
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE chain AS (
      SELECT id, "parentId" FROM "Bug" WHERE id = ${start}
      UNION
      SELECT b.id, b."parentId" FROM "Bug" b JOIN chain c ON b.id = c."parentId"
    ) SELECT id FROM chain`;
  return rows.map(({ id }) => id);
}

export async function ticketFamily(bugId: string, visible: Prisma.BugWhereInput) {
  const select = familySelect(visible);
  const [self, rows] = await Promise.all([
    prisma.bug.findFirst({ where: { ...visible, id: bugId }, select: { parentId: true, grouping: true } }),
    prisma.bug.findMany({ where: { ...visible, parentId: bugId }, orderBy: { number: "asc" }, select }),
  ]);
  const ancestors: FamilyTicket[] = [];
  if (self?.parentId) {
    const ids = await ancestorIds(prisma, self.parentId);
    const parents = await prisma.bug.findMany({ where: { ...visible, id: { in: ids } }, select });
    const byId = new Map(parents.map(row => [row.id, row]));
    byId.delete(bugId);
    // Stop at the first missing or hidden link rather than inventing a direct parent.
    let row = byId.get(self.parentId);
    while (row) {
      ancestors.push(toFamilyTicket(row));
      byId.delete(row.id);
      row = row.parentId ? byId.get(row.parentId) : undefined;
    }
    ancestors.reverse();
  }
  const children = rows.map(toFamilyTicket);
  return {
    issueId: bugId, grouping: self?.grouping ?? null, parent: ancestors.at(-1) ?? null, ancestors, children,
    progress: { live: children.filter((child) => child.status === "resolved").length, total: children.length },
  };
}

type ParentChange =
  | { ok: true; parentId: string | null }
  | { ok: false; status: 400 | 404 | 409; error: string; message: string };

const fail = (status: 400 | 404 | 409, error: string, message: string): ParentChange => ({ ok: false, status, error, message });

/** Validate and apply both fields together. Serialise moves within an organisation so competing moves
 * cannot both see the old tree and make each ticket the other's parent. */
export async function changeFamily(
  organisationId: string, bugId: string, actorId: string, visible: Prisma.BugWhereInput,
  { parent, grouping }: { parent?: string | null; grouping?: TicketGrouping | null },
): Promise<ParentChange> {
  return prisma.$transaction(async (tx): Promise<ParentChange> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"ticket-family:" + organisationId}, 0))`;
    const child = await tx.bug.findFirst({
      where: { ...visible, id: bugId },
      select: { number: true, grouping: true, parentId: true },
    });
    if (!child) return fail(404, "not_found", "This ticket is unavailable.");
    const history: Prisma.BugActivityCreateManyInput[] = [];
    const changes: Prisma.BugUncheckedUpdateInput = {};
    let parentId = child.parentId;
    const label = formatIssueNumber(child.number);
    if (parent !== undefined) {
      if (parent !== null && !parent.trim()) return fail(400, "invalid_request", "Enter a ticket number, like #12.");
      const id = parent === null ? null : await issueIdFor(tx, parent.trim().replace(/^#/, ""), organisationId);
      const target = id ? await tx.bug.findFirst({ where: { ...visible, id }, select: { id: true, number: true } }) : null;
      if (parent !== null && !target) return fail(404, "not_found", "That ticket is unavailable.");
      parentId = target?.id ?? null;
      if (parentId !== child.parentId) {
        if (parentId && (await ancestorIds(tx, parentId)).includes(bugId)) {
          return fail(409, "parent_cycle", "A ticket cannot sit under itself or one of its descendants.");
        }
        changes.parentId = parentId;
        history.push({
          bugId, actorId, type: "parent_changed",
          summary: target ? `put ${label} under ${formatIssueNumber(target.number)}` : `removed the parent of ${label}`,
          metadata: { field: "parent", from: child.parentId, to: parentId },
        });
        if (target) history.push({
          bugId: target.id, actorId, type: "parent_changed", summary: `put ${label} under this ticket`,
          metadata: { field: "children", added: bugId, addedNumber: child.number },
        });
        if (child.parentId) history.push({
          bugId: child.parentId, actorId, type: "parent_changed", summary: `took ${label} out from under this ticket`,
          metadata: { field: "children", removed: bugId },
        });
      }
    }
    if (grouping !== undefined && child.grouping !== grouping) {
      changes.grouping = grouping;
      history.push({
        bugId, actorId, type: "parent_changed",
        summary: grouping ? `named ${label} ${grouping === "epic" ? "an Epic" : "a Feature"}` : `removed the grouping from ${label}`,
        metadata: { field: "grouping", from: child.grouping, to: grouping },
      });
    }
    if (history.length) {
      await tx.bug.update({ where: { id: bugId }, data: changes });
      await tx.bugActivity.createMany({ data: history });
    }
    return { ok: true, parentId };
  });
}
