import type { Prisma, Status, Substatus, TicketGrouping } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseIssueRef } from "@/lib/duplicates";
import { formatIssueNumber } from "@/lib/issue-number";
import { refOf, type ProjectRef } from "@/lib/project-paths";

/**
 * Parent tickets (#1501). Any ticket can sit under another ticket of its organisation, in any project, and nesting
 * has no limit: an Epic holds Features, a Feature holds tickets, and so on down. A ticket is never its own ancestor.
 * A ticket that holds others can be named a Feature or an Epic, which shows as a tag. People set both from the
 * ticket page (Set parent, Name as); agents with `POST /api/v1/issues/{id}/parent`.
 */

export const TICKET_GROUPINGS: readonly TicketGrouping[] = ["feature", "epic"];

/** How a grouping reads on a tag. */
export function groupingLabel(grouping: TicketGrouping | null | undefined): string | null {
  return grouping === "epic" ? "Epic" : grouping === "feature" ? "Feature" : null;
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

const familySelect = {
  id: true,
  number: true,
  title: true,
  status: true,
  substatus: true,
  grouping: true,
  parentId: true,
  project: { select: { name: true, slug: true, organisation: { select: { slug: true } } } },
  _count: { select: { children: { where: { isDeleted: false } } } },
} satisfies Prisma.BugSelect;

type FamilyRow = Prisma.BugGetPayload<{ select: typeof familySelect }>;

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

/** The most ancestors walked, as a guard against a cycle that slipped in some other way. */
const MAX_DEPTH = 100;

/**
 * A ticket's place in its family: its ancestors from the top down (the root first, its own parent last) and the
 * tickets directly under it, with how many of those are Live.
 */
export async function ticketFamily(bugId: string): Promise<{
  ancestors: FamilyTicket[];
  children: FamilyTicket[];
  progress: { live: number; total: number };
}> {
  const ancestors: FamilyTicket[] = [];
  const self = await prisma.bug.findUnique({ where: { id: bugId }, select: { parentId: true } });
  let next = self?.parentId ?? null;
  const seen = new Set<string>([bugId]);
  while (next && !seen.has(next) && ancestors.length < MAX_DEPTH) {
    seen.add(next);
    const row = await prisma.bug.findFirst({ where: { id: next, isDeleted: false }, select: familySelect });
    if (!row) break;
    ancestors.unshift(toFamilyTicket(row));
    next = row.parentId;
  }
  const rows = await prisma.bug.findMany({
    where: { parentId: bugId, isDeleted: false },
    orderBy: [{ number: "asc" }],
    select: familySelect,
  });
  const children = rows.map(toFamilyTicket);
  return {
    ancestors,
    children,
    progress: { live: children.filter((child) => child.status === "resolved").length, total: children.length },
  };
}

export type ParentChange =
  | { ok: true; parent: FamilyTicket | null; grouping: TicketGrouping | null }
  | { ok: false; status: 400 | 404 | 409; error: string; message: string };

const fail = (status: 400 | 404 | 409, error: string, message: string): ParentChange => ({ ok: false, status, error, message });

/** Whether `candidateId` is `bugId` itself or sits anywhere under it: making it the parent would close a loop. */
async function isSelfOrDescendant(bugId: string, candidateId: string): Promise<boolean> {
  let current: string | null = candidateId;
  const seen = new Set<string>();
  while (current && !seen.has(current) && seen.size <= MAX_DEPTH) {
    if (current === bugId) return true;
    seen.add(current);
    const row: { parentId: string | null } | null = await prisma.bug.findUnique({ where: { id: current }, select: { parentId: true } });
    current = row?.parentId ?? null;
  }
  return false;
}

/**
 * Put a ticket under another (`parentRef`: a number like #12, or an id) in any project of the organisation, or take
 * it out from under its parent (`parentRef` null). 409 `parent_cycle` when the other ticket is this one or sits
 * under it. Both tickets' histories say what changed.
 */
export async function setParent(organisationId: string, bugId: string, parentRef: string | null, actorUserId: string): Promise<ParentChange> {
  const child = await prisma.bug.findFirst({
    where: { id: bugId, organisationId, isDeleted: false },
    select: { id: true, number: true, grouping: true, parentId: true, projectId: true, parent: { select: { id: true, number: true } } },
  });
  if (!child) return fail(404, "not_found", "This ticket no longer exists or was deleted.");

  if (parentRef === null) {
    if (!child.parentId) return { ok: true, parent: null, grouping: child.grouping };
    const former = child.parent!;
    await prisma.$transaction(async (tx) => {
      await tx.bug.update({ where: { id: child.id }, data: { parentId: null } });
      await tx.bugActivity.createMany({ data: [
        { bugId: child.id, actorId: actorUserId, type: "parent_changed", summary: `took ${formatIssueNumber(child.number)} out from under ${formatIssueNumber(former.number)}`, metadata: { field: "parent", from: former.id, to: null } },
        { bugId: former.id, actorId: actorUserId, type: "parent_changed", summary: `took ${formatIssueNumber(child.number)} out from under this ticket`, metadata: { field: "children", removed: child.id } },
      ] });
    });
    return { ok: true, parent: null, grouping: child.grouping };
  }

  const ref = parseIssueRef(parentRef);
  if (!ref) return fail(400, "invalid_request", "Enter a ticket number, like #12.");
  const parent = await prisma.bug.findFirst({
    where: { organisationId, isDeleted: false, ...("number" in ref ? { number: ref.number } : { id: ref.id }) },
    select: { ...familySelect, projectId: true },
  });
  if (!parent) return fail(404, "not_found", "That ticket doesn't exist in this organisation or was deleted.");
  if (parent.id === child.id) return fail(409, "parent_cycle", "A ticket can't be its own parent.");
  if (child.parentId === parent.id) return { ok: true, parent: toFamilyTicket(parent), grouping: child.grouping };
  if (await isSelfOrDescendant(child.id, parent.id)) {
    return fail(409, "parent_cycle", `${formatIssueNumber(parent.number)} sits under this ticket, so it can't be its parent.`);
  }

  const sameProject = parent.projectId === child.projectId;
  const named = `${formatIssueNumber(parent.number)}${sameProject ? "" : ` (${parent.project.name})`}`;
  await prisma.$transaction(async (tx) => {
    await tx.bug.update({ where: { id: child.id }, data: { parentId: parent.id } });
    await tx.bugActivity.createMany({ data: [
      { bugId: child.id, actorId: actorUserId, type: "parent_changed", summary: `put ${formatIssueNumber(child.number)} under ${named}`, metadata: { field: "parent", from: child.parentId, to: parent.id, toNumber: parent.number } },
      { bugId: parent.id, actorId: actorUserId, type: "parent_changed", summary: `put ${formatIssueNumber(child.number)} under this ticket`, metadata: { field: "children", added: child.id, addedNumber: child.number } },
      ...(child.parent ? [{ bugId: child.parent.id, actorId: actorUserId, type: "parent_changed" as const, summary: `moved ${formatIssueNumber(child.number)} to ${named}`, metadata: { field: "children", removed: child.id } }] : []),
    ] });
  });
  return { ok: true, parent: toFamilyTicket(parent), grouping: child.grouping };
}

/** Name a ticket a Feature or an Epic, or neither (null). */
export async function setGrouping(organisationId: string, bugId: string, grouping: TicketGrouping | null, actorUserId: string): Promise<ParentChange> {
  const bug = await prisma.bug.findFirst({
    where: { id: bugId, organisationId, isDeleted: false },
    select: { id: true, number: true, grouping: true, parent: { select: familySelect } },
  });
  if (!bug) return fail(404, "not_found", "This ticket no longer exists or was deleted.");
  const parent = bug.parent ? toFamilyTicket(bug.parent) : null;
  if (bug.grouping === grouping) return { ok: true, parent, grouping };
  await prisma.$transaction(async (tx) => {
    await tx.bug.update({ where: { id: bug.id }, data: { grouping } });
    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: actorUserId,
        type: "parent_changed",
        summary: grouping ? `named ${formatIssueNumber(bug.number)} ${grouping === "epic" ? "an Epic" : "a Feature"}` : `stopped calling ${formatIssueNumber(bug.number)} ${bug.grouping === "epic" ? "an Epic" : "a Feature"}`,
        metadata: { field: "grouping", from: bug.grouping, to: grouping },
      },
    });
  });
  return { ok: true, parent, grouping };
}

/** Read `grouping` from a request: "feature", "epic", or "none" / null for neither. Undefined when not given. */
export function parseGrouping(value: unknown): TicketGrouping | null | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (value === null || value === "none" || value === "") return null;
  return value === "feature" || value === "epic" ? value : "invalid";
}
