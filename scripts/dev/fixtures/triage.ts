import type { PrismaClient, ReproductionResult, TicketDomain, TicketSeverity } from "@prisma/client";
import { missingIssueTypes } from "../../../lib/default-issue-types";

/**
 * Sample triage for the local Demo project: the first few Open tickets triaged (one with no domain), two of them with
 * a reproduction history, and every other Open ticket left waiting for triage. Safe to run again: a ticket that is
 * triaged already is left alone.
 */

type Sample = {
  type: string;
  priority: 2 | 3 | 4 | 5;
  severity: TicketSeverity;
  domain: TicketDomain | null;
  /** Oldest first: the last is the ticket's state now. */
  tries?: { result: ReproductionResult; body: string; hoursAgo: number }[];
};

export const SAMPLE_TRIAGE: Sample[] = [
  {
    type: "Bug", priority: 5, severity: "major", domain: "ux",
    tries: [
      { result: "not_reproduced", body: "Tried it on Chrome 142 with a desktop window. The page behaved as expected.", hoursAgo: 30 },
      { result: "reproduced", body: "Happens every time at 375 px wide, on Chrome and Safari. Open the page and scroll once.", hoursAgo: 6 },
    ],
  },
  { type: "Feature", priority: 3, severity: "minor", domain: null },
  {
    type: "Performance", priority: 4, severity: "major", domain: "performance",
    tries: [{ result: "not_reproduced", body: "The list loaded in 300 ms with 500 tickets in it. It may need more data than I had.", hoursAgo: 12 }],
  },
];

export async function applySampleTriage(db: PrismaClient, scope: { organisationId: string; projectId: string; userId: string }): Promise<number> {
  // As the app makes them the first time they are needed.
  await db.issueType.createMany({ data: missingIssueTypes([]).map((type) => ({ ...type, organisationId: scope.organisationId })), skipDuplicates: true });
  const tickets = await db.bug.findMany({
    where: { projectId: scope.projectId, track: "product", status: "open", isDeleted: false, grouping: null },
    orderBy: { number: "desc" },
    take: SAMPLE_TRIAGE.length,
    select: { id: true, triagedAt: true },
  });
  let triaged = 0;
  for (const [index, ticket] of tickets.entries()) {
    if (ticket.triagedAt) continue;
    const sample = SAMPLE_TRIAGE[index];
    const type = await db.issueType.findUniqueOrThrow({ where: { organisationId_name: { organisationId: scope.organisationId, name: sample.type } }, select: { id: true } });
    await db.bug.update({
      where: { id: ticket.id },
      data: {
        typeId: type.id, priority: sample.priority, priorityVoteCount: 0, severity: sample.severity, domain: sample.domain,
        triagedAt: new Date(Date.now() - 4 * 60 * 60_000), triagedById: scope.userId,
      },
    });
    for (const attempt of sample.tries ?? []) {
      const createdAt = new Date(Date.now() - attempt.hoursAgo * 60 * 60_000);
      const comment = await db.comment.create({ data: { bugId: ticket.id, authorId: scope.userId, body: attempt.body, createdAt }, select: { id: true } });
      await db.ticketReproduction.create({ data: { bugId: ticket.id, commentId: comment.id, userId: scope.userId, result: attempt.result, createdAt } });
    }
    triaged += 1;
  }
  return triaged;
}
