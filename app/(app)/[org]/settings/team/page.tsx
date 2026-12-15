import type { Metadata } from "next";
import { ProjectPendingJoinRequestsBanner, type PendingJoinRequestItem } from "@/components/project-pending-join-requests";
import { activeIn, activeLevels, levelIn } from "@/lib/agents/active-in";
import { INVITE_TTL_DAYS, pendingInvites } from "@/lib/invites";
import { joinAnswersSummary } from "@/lib/join-questions";
import { MEMBERSHIP_ROLE_LABELS, organisationMembersFrom } from "@/lib/organisations";
import { prisma } from "@/lib/prisma";
import { currentShareLink } from "@/lib/share-invites";
import { loadOrg } from "../org-context";
import { OrgPageHeader, ReadOnlyNote } from "../org-ui";
import { InviteModal } from "./invite-modal";
import { TeamTable, type TeamCollaborator, type TeamMember } from "./team-table";

export const metadata: Metadata = { title: "Team" };

const MEMBER_LIMIT = 1000;

async function quietly<T>(label: string, task: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await task();
  } catch (error) {
    console.error(`[org] ${label} failed`, error);
    return empty;
  }
}

/**
 * Memberships and users are loaded apart so a membership whose user row is gone is skipped rather than failing the
 * page (see organisationMembersFrom). Owners and admins also get what each person said when they joined.
 */
function loadMembers(organisationId: string, withJoinAnswers: boolean): Promise<TeamMember[]> {
  return quietly("members", async () => {
    const rows = await prisma.membership.findMany({
      where: { organisationId },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      take: MEMBER_LIMIT,
      select: { role: true, createdAt: true, userId: true, strengths: true, hiddenTypeIds: true },
    });
    if (rows.length === 0) return [];
    const userIds = rows.map((row) => row.userId);
    const [people, agentsByOwner] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true, image: true, role: true } }),
      withJoinAnswers ? loadAgentsByOwner(organisationId, userIds) : new Map<string, TeamMember["agents"]>(),
    ]);
    const joinedAs = new Map(rows.map((row) => [row.userId, withJoinAnswers ? joinAnswersSummary(row) : null]));
    const hiddenTypeIds = new Map(rows.map((row) => [row.userId, withJoinAnswers ? row.hiddenTypeIds : []]));
    return organisationMembersFrom(rows, people).map((member) => ({
      id: member.user.id,
      name: member.user.name,
      email: member.user.email,
      image: member.user.image,
      role: member.role,
      roleLabel: MEMBERSHIP_ROLE_LABELS[member.role],
      siteSuperAdmin: member.user.role === "super_admin",
      joinedAt: member.createdAt.toISOString(),
      agents: agentsByOwner.get(member.user.id) ?? [],
      joinedAs: joinedAs.get(member.user.id) ?? null,
      hiddenTypeIds: hiddenTypeIds.get(member.user.id) ?? [],
    }));
  }, []);
}

async function loadAgentsByOwner(organisationId: string, userIds: string[]) {
  const agents = await quietly("member agents", () => prisma.agent.findMany({
    where: { ...activeIn(organisationId), ownerUserId: { in: userIds }, revokedAt: null },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, ownerUserId: true, activations: activeLevels },
  }), []);
  const agentsByOwner = new Map<string, TeamMember["agents"]>();
  for (const agent of agents) {
    const list = agentsByOwner.get(agent.ownerUserId) ?? [];
    list.push({ id: agent.id, name: agent.name, level: levelIn(agent, organisationId) });
    agentsByOwner.set(agent.ownerUserId, list);
  }
  return agentsByOwner;
}

function loadCollaborators(organisationId: string, canManage: boolean): Promise<TeamCollaborator[]> {
  return quietly("collaborators", async () => {
    const rows = await prisma.projectMembership.findMany({
      where: { project: { organisationId } },
      include: {
        project: { select: { name: true, slug: true, organisation: { select: { slug: true } } } },
        user: { select: { name: true, email: true, image: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    const agentsByOwner = canManage && rows.length > 0
      ? await loadAgentsByOwner(organisationId, [...new Set(rows.map((row) => row.userId))])
      : undefined;
    return rows.map((r) => ({
      projectId: r.projectId,
      projectName: r.project.name,
      projectSlug: r.project.slug,
      orgSlug: r.project.organisation.slug,
      userId: r.userId,
      userName: r.user.name,
      userEmail: r.user.email,
      userImage: r.user.image,
      agents: agentsByOwner?.get(r.userId) ?? [],
      createdAt: r.createdAt.toISOString(),
    }));
  }, []);
}

function loadJoinRequests(organisationId: string): Promise<PendingJoinRequestItem[]> {
  return quietly("join requests", () =>
    prisma.projectJoinRequest.findMany({
      where: { project: { organisationId }, status: "pending" },
      include: {
        project: { select: { id: true, name: true, slug: true, organisation: { select: { slug: true } } } },
        user: { select: { id: true, name: true, email: true, image: true } },
      },
      orderBy: { createdAt: "desc" },
    }), []);
}

/**
 * The organisation's team (#team), one page: everyone in it, the invites still waiting and the people who work on one
 * project, in one table, with Invite at the right for owners and admins. It replaces the separate Members and Invites
 * pages.
 */
export default async function OrgTeamPage() {
  const { user, org } = await loadOrg();
  if (!org) return null;

  const [members, collaborators, joinRequests, invites, link, issueTypes] = await Promise.all([
    loadMembers(org.id, org.admin),
    loadCollaborators(org.id, org.admin),
    org.admin ? loadJoinRequests(org.id) : Promise.resolve([]),
    org.admin ? quietly("invites", () => pendingInvites(prisma, org.id), []) : Promise.resolve([]),
    org.admin ? quietly("invite link", () => currentShareLink(prisma, org.id), null) : Promise.resolve(null),
    // #category-access: the types owners and admins choose from for what each member may see.
    org.admin
      ? quietly("issue types", () => prisma.issueType.findMany({
          where: { organisationId: org.id },
          orderBy: [{ track: "asc" }, { name: "asc" }],
          select: { id: true, name: true, security: true },
        }), [])
      : Promise.resolve([]),
  ]);
  const ownerCount = members.filter((member) => member.role === "owner").length;
  const teamInvites = invites.map((invite) => ({ id: invite.id, email: invite.email, invitedByName: invite.invitedByName, expiresAt: new Date(invite.expiresAt).toISOString() }));

  return (
    <div className="space-y-4">
      <OrgPageHeader
        title="Team"
        actions={org.admin ? <InviteModal organisationId={org.id} organisationName={org.name} inviteTtlDays={INVITE_TTL_DAYS} link={link} /> : null}
      >
        Manage members and pending invitations for {org.name}. Owners change roles;
        owners and admins invite and remove people.
      </OrgPageHeader>
      {org.admin && joinRequests.length > 0 ? (
        <ProjectPendingJoinRequestsBanner requests={joinRequests} orgRef={org.slug} projectName={org.name} />
      ) : null}
      {org.admin ? null : <ReadOnlyNote>You can see who is here and leave the organisation. Only owners and admins can invite or remove people.</ReadOnlyNote>}
      <TeamTable
        organisationId={org.id}
        organisationName={org.name}
        viewerId={user.id}
        members={members}
        invites={teamInvites}
        collaborators={collaborators}
        ownerCount={ownerCount}
        canChangeRoles={org.owner}
        canManage={org.admin}
        issueTypes={issueTypes}
      />
    </div>
  );
}
