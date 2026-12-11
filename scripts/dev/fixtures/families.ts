import type { PrismaClient, TicketGrouping } from "@prisma/client";

/**
 * Sample Epics and Features (#1501) for the local Demo project: two Epics, Features under them, one Feature nested in
 * another, and existing Demo tickets filed under each by their titles. Safe to run again: a grouping ticket that
 * already exists (same title) is reused, and children are only moved under it.
 */

type Group = {
  title: string;
  grouping: TicketGrouping;
  summary: string;
  /** Demo tickets whose title contains this go under it (open work first, at most `take`). */
  childTitle?: string;
  take?: number;
  groups?: Group[];
};

export const SAMPLE_FAMILIES: Group[] = [
  {
    title: "Make Demo comfortable on phones and empty screens",
    grouping: "epic",
    summary: "Every page reads well at phone width and never shows a blank panel without saying why.",
    groups: [
      {
        title: "Phone width fixes",
        grouping: "feature",
        summary: "Pages that are unreadable at 375 px get a layout that fits.",
        childTitle: "is unreadable at phone width",
        take: 6,
        groups: [
          {
            title: "Phone width: the issue list",
            grouping: "feature",
            summary: "The issue list's own phone layout, split out of Phone width fixes.",
            childTitle: "The issue list is unreadable at phone width",
            take: 3,
          },
        ],
      },
      {
        title: "Clear empty states",
        grouping: "feature",
        summary: "Empty panels say why they are empty and what to do next.",
        childTitle: "Add a clear empty state",
        take: 6,
      },
    ],
  },
  {
    title: "A reliable agent API",
    grouping: "epic",
    summary: "Agents get answers they can rely on: no server errors, and the filters they ask for.",
    groups: [
      {
        title: "No 500s on deleted issues",
        grouping: "feature",
        summary: "Endpoints answer 404, not 500, when the issue was deleted.",
        childTitle: "returns 500 for a deleted issue",
        take: 6,
      },
      {
        title: "Filters for agents",
        grouping: "feature",
        summary: "Agents can filter lists by assignee.",
        childTitle: "Let agents filter",
        take: 5,
      },
    ],
  },
];

export async function applySampleFamilies(
  db: PrismaClient,
  scope: { organisationId: string; projectId: string; reporterId: string },
): Promise<{ groups: number; children: number }> {
  let groups = 0;
  let children = 0;

  const place = async (group: Group, parentId: string | null): Promise<void> => {
    const existing = await db.bug.findFirst({ where: { projectId: scope.projectId, title: group.title, isDeleted: false }, select: { id: true } });
    const ticket = existing ?? await db.bug.create({
      data: {
        organisationId: scope.organisationId,
        projectId: scope.projectId,
        reporterId: scope.reporterId,
        beneficiaryUserId: scope.reporterId,
        title: group.title,
        summary: group.summary,
        description: `## Summary\n\n${group.summary}\n`,
        status: "open",
        substatus: "open",
        vettedAt: new Date(),
      },
      select: { id: true },
    });
    await db.bug.update({ where: { id: ticket.id }, data: { grouping: group.grouping, parentId } });
    groups += 1;

    // Nested groups first, so their tickets are taken before this group's broader title match.
    for (const sub of group.groups ?? []) await place(sub, ticket.id);

    if (group.childTitle) {
      const rows = await db.bug.findMany({
        where: {
          projectId: scope.projectId,
          isDeleted: false,
          grouping: null,
          title: { contains: group.childTitle },
          OR: [{ parentId: null }, { parentId: ticket.id }],
        },
        orderBy: [{ number: "asc" }],
        take: group.take ?? 6,
        select: { id: true },
      });
      if (rows.length) {
        await db.bug.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { parentId: ticket.id } });
        children += rows.length;
      }
    }
  };

  for (const group of SAMPLE_FAMILIES) await place(group, null);
  return { groups, children };
}
