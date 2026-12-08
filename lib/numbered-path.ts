import { prisma } from "@/lib/prisma";
import { projectPath, refOf } from "@/lib/project-paths";

/**
 * Where a number goes in an organisation (#one-number, #one-ticket). Every ticket has one number, and an old number
 * that names another ticket (a converted idea's) is an alias of it: `/<org>/<project>/<n>` and the old
 * `/<org>/<project>/ideas/<n>` both lead to it, whichever of the organisation's projects holds it. Null when nothing
 * has the number.
 */
const select = { number: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } };
const live = { isDeleted: false, project: { archivedAt: null } };

/** The page an old number (an alias) leads to: the ticket it names now. */
export async function ideaNumberPath(organisationId: string, number: number): Promise<string | null> {
  const alias = await prisma.issueNumberAlias.findUnique({
    where: { organisationId_number: { organisationId, number } },
    select: { bug: { select: { ...select, isDeleted: true, project: { select: { slug: true, archivedAt: true, organisation: { select: { slug: true } } } } } } },
  });
  const ticket = alias?.bug;
  if (!ticket || ticket.isDeleted || ticket.project.archivedAt) return null;
  return projectPath(refOf(ticket.project), `/${ticket.number}`);
}

/** The page of the organisation's ticket with this number, directly or through an alias. */
export async function issueNumberPath(organisationId: string, number: number): Promise<string | null> {
  const issue = await prisma.bug.findFirst({ where: { organisationId, number, ...live }, select });
  return issue ? projectPath(refOf(issue.project), `/${number}`) : ideaNumberPath(organisationId, number);
}
