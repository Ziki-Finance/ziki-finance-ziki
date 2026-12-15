import "server-only";
import type { MembershipRole, Status } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bugInOrganisation } from "@/lib/organisation-context";
import { deliveredByPerson } from "@/lib/delivered-ranking";
import { categoryViewerFor, scopedPrisma } from "@/lib/category-access";
import { issueHref } from "@/lib/issue-ref";
import { teamAgentsForMember, teamAssignedWorkForMember, type TeamAgentWork } from "@/lib/team-directory";
import type { SessionAppUser } from "@/lib/auth-helpers";

/** How many of their latest reported and assigned tickets their summary lists. */
const RECENT = 10;

export type PersonTicket = { id: string; number: number; title: string; status: Status; href: string; at: string };

export type PersonSummary = {
  name: string;
  image: string | null;
  joinedAt: string;
  /** Their role in the organisation they are in; null outside one. */
  organisationRole: MembershipRole | null;
  reported: number;
  resolved: number;
  assigned: number;
  /** Tickets delivered for them (by their agents) in the organisation they are in. */
  delivered: number;
  agents: number;
  recentReported: PersonTicket[];
  recentAssigned: PersonTicket[];
  /** Assigned to them and claimed by none of their agents (#447). */
  unclaimed: TeamAgentWork[];
};

/**
 * Everything about the signed-in person in the organisation they are in, for the You card on My agents: what they
 * reported and how much of it was resolved, what is assigned to them, what their agents delivered for them, and
 * their latest tickets. Only work of the types they may see (#category-access) is counted.
 */
export async function loadPersonSummary(user: SessionAppUser, organisationId: string | null): Promise<PersonSummary | null> {
  const scope = bugInOrganisation(organisationId);
  const db = scopedPrisma(await categoryViewerFor(user, organisationId));
  const ticketSelect = {
    id: true,
    number: true,
    title: true,
    status: true,
    createdAt: true,
    updatedAt: true,
    project: { select: { slug: true, organisation: { select: { slug: true } } } },
  } as const;

  const [person, membership, counts, assigned, recentReported, recentAssigned, agents] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { name: true, email: true, image: true, createdAt: true } }),
    organisationId
      ? prisma.membership.findFirst({ where: { organisationId, userId: user.id }, select: { role: true } })
      : null,
    db.bug.groupBy({ by: ["status"], where: { reporterId: user.id, isDeleted: false, ...scope }, _count: { _all: true } }),
    db.bug.count({ where: { assigneeId: user.id, isDeleted: false, ...scope } }),
    db.bug.findMany({ where: { reporterId: user.id, isDeleted: false, ...scope }, select: ticketSelect, orderBy: { createdAt: "desc" }, take: RECENT }),
    db.bug.findMany({ where: { assigneeId: user.id, isDeleted: false, ...scope }, select: ticketSelect, orderBy: { updatedAt: "desc" }, take: RECENT }),
    organisationId ? teamAgentsForMember(prisma, organisationId, user.id) : Promise.resolve([]),
  ]);
  if (!person) return null;

  const [delivered, unclaimed] = organisationId
    ? await Promise.all([
        deliveredByPerson(prisma, organisationId).then((byPerson) => byPerson.get(user.id) ?? 0),
        membership ? teamAssignedWorkForMember(prisma, organisationId, user.id, agents) : Promise.resolve([]),
      ])
    : [0, []];

  const ticket = (row: (typeof recentReported)[number], at: Date): PersonTicket => ({
    id: row.id,
    number: row.number,
    title: row.title,
    status: row.status,
    href: issueHref(row),
    at: at.toISOString(),
  });

  return {
    name: person.name ?? person.email ?? "You",
    image: person.image,
    joinedAt: person.createdAt.toISOString(),
    organisationRole: membership?.role ?? null,
    reported: counts.reduce((sum, row) => sum + row._count._all, 0),
    resolved: counts.find((row) => row.status === "resolved")?._count._all ?? 0,
    assigned,
    delivered,
    agents: agents.length,
    recentReported: recentReported.map((row) => ticket(row, row.createdAt)),
    recentAssigned: recentAssigned.map((row) => ticket(row, row.updatedAt)),
    unclaimed,
  };
}
