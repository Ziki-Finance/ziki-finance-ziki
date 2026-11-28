"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import type { AgentLevel } from "@prisma/client";
import { Avatar } from "@/components/avatar";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { LocalTime } from "@/components/local-time";
import { MemberActionsMenu, MemberRoleActions } from "@/components/member-role-actions";
import { TeamAgentLevelControl } from "@/components/team-agent-level";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { settableLevels } from "@/lib/agents/levels";
import type { OrganisationRole } from "@/lib/organisation-role";
import { PILL_TONES, type PillTone } from "@/lib/pill-tones";
import { issuesPath, projectRef } from "@/lib/project-paths";
import { revokeInviteAction } from "@/app/(app)/organisations/actions";
import { removeProjectMemberAction } from "@/app/actions/project-join-requests";

export type TeamMember = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: OrganisationRole;
  /** The role's display label, from MEMBERSHIP_ROLE_LABELS. */
  roleLabel: string;
  siteSuperAdmin: boolean;
  joinedAt: string;
  agents: { id: string; name: string; level: AgentLevel }[];
  /** What they said when they joined (#join-questions): owners and admins only, null when unanswered or hidden. */
  joinedAs: string | null;
};

/** An email invite nobody has accepted yet. */
export type TeamInvite = { id: string; email: string; invitedByName: string; expiresAt: string };

/** Someone with access to one project only, without organisation membership. */
export type TeamCollaborator = {
  projectId: string;
  projectName: string;
  projectSlug: string;
  orgSlug: string;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  userImage: string | null;
  agents: TeamMember["agents"];
  createdAt: string;
};

type Group = "members" | "invites";
const PEOPLE_PER_PAGE = 15;
const MANAGEABLE_AGENT_LEVELS = settableLevels({ isOwner: false, isAdminOfOrganisation: true });

/** Each kind of person's label colour, from the pills the Work Feed uses for an item's state. */
const roleTone: Record<OrganisationRole, PillTone> = { owner: "yellow", admin: "blue", member: "grey" };

function has(query: string, ...values: (string | null | undefined)[]): boolean {
  const q = query.trim().toLocaleLowerCase();
  return !q || values.some((value) => (value ?? "").toLocaleLowerCase().includes(q));
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

/** A group's heading and count, then its cards on the grey well, as the Work Feed lays out New ideas. */
function TeamSection({ id, title, count, children }: { id: string; title: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 px-1 text-[15px] font-semibold text-zk-text">
        {title} <span className="ml-1 text-[13px] font-medium tabular-nums text-zk-muted">{count}</span>
      </h2>
      <ul className="m-0 flex list-none flex-col gap-2 rounded-panel bg-zk-bg p-2" aria-label={title}>
        {children}
      </ul>
    </section>
  );
}

/**
 * One person as a Work Feed card: their avatar, their name in bold, a muted line of what to know (email,
 * when they joined), and on the right their role beside their available actions.
 */
function PersonCard({
  name,
  image,
  you,
  meta,
  note,
  label,
  tone,
  actions,
}: {
  name: string;
  image: string | null;
  you?: boolean;
  meta: ReactNode;
  /** The meta line's tooltip: what they said when they joined, when there is something. */
  note?: string | null;
  label: string;
  tone: PillTone;
  actions?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-center gap-3 rounded-panel border border-zk-border bg-zk-surface px-3 py-2.5 transition hover:bg-zk-chip">
      <Avatar name={name} image={image} size="lg" />
      <div className="min-w-0 flex-1">
        <p className="m-0 flex min-w-0 items-center gap-1.5 text-[15px] font-semibold text-zk-text">
          <span className="truncate">{name}</span>
          {you ? <span className="shrink-0 text-xs font-normal text-zk-muted">(you)</span> : null}
        </p>
        <p className="m-0 mt-0.5 truncate text-[13px] text-zk-muted" title={note ?? undefined}>{meta}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="rounded-md px-2 py-0.5 text-[11.5px] font-semibold" style={PILL_TONES[tone]}>{label}</span>
        {actions}
      </div>
    </li>
  );
}

/** Parts of the meta line, joined with a dot as on the Work Feed's cards. */
function Meta({ parts }: { parts: ReactNode[] }) {
  const shown = parts.filter((part) => part !== null && part !== false && part !== "");
  return (
    <>
      {shown.map((part, index) => (
        <span key={index}>
          {index > 0 ? " · " : null}
          {part}
        </span>
      ))}
    </>
  );
}

function ProjectMemberActions({ userName, userId, projects, onManageAgents }: {
  userName: string;
  userId: string;
  projects: TeamCollaborator[];
  onManageAgents?: () => void;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const actions = projects.map((project) => ({
    key: project.projectId,
    label: `Remove from ${project.projectName}`,
    danger: true,
    project,
  }));

  async function remove(project: TeamCollaborator) {
    const confirmed = await confirm({
      title: `Remove ${userName} from ${project.projectName}?`,
      body: `${userName} will lose access to contribute to ${project.projectName}.`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) return;
    const formData = new FormData();
    formData.set("projectId", project.projectId);
    formData.set("userId", userId);
    startTransition(async () => {
      try {
        await removeProjectMemberAction(formData);
      } catch {
        toast("Couldn't remove that member. Try again.", "error");
      }
    });
  }

  return (
    <MemberActionsMenu userName={userName} actions={actions} pending={pending}
      onSelect={({ project }) => void remove(project)} onManageAgents={onManageAgents} />
  );
}

/** The team directory groups members and pending invites before pagination. */
export function TeamTable({
  organisationId,
  organisationName,
  viewerId,
  members,
  invites,
  collaborators,
  ownerCount,
  canChangeRoles,
  canManage,
}: {
  organisationId: string;
  organisationName: string;
  viewerId: string;
  members: TeamMember[];
  invites: TeamInvite[];
  collaborators: TeamCollaborator[];
  ownerCount: number;
  canChangeRoles: boolean;
  /** Owners and admins: remove people and revoke invites. */
  canManage: boolean;
}) {
  const searchId = useId();
  const manageAgentsTitleId = useId();
  const manageAgentsDescriptionId = useId();
  const manageAgentsDialog = useRef<HTMLDialogElement>(null);
  const [managedMemberId, setManagedMemberId] = useState<string | null>(null);
  const managedMember = canManage ? members.find((member) => member.id === managedMemberId) : undefined;
  const managedCollaborator = canManage && !managedMember
    ? collaborators.find((person) => person.userId === managedMemberId)
    : undefined;
  const managedAgents = managedMember?.agents ?? managedCollaborator?.agents ?? [];
  const managedName = managedMember?.name ?? managedMember?.email ?? managedCollaborator?.userName ?? managedCollaborator?.userEmail ?? "Member";
  const searchInput = useRef<HTMLInputElement>(null);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<Group>("members");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (managedMemberId && !manageAgentsDialog.current?.open) manageAgentsDialog.current?.showModal();
  }, [managedMemberId]);

  function closeSearch() {
    setSearchOpen(false);
    if (query) {
      setQuery("");
      setPage(1);
    }
    searchToggle.current?.focus();
  }

  const memberIds = new Set(members.map((member) => member.id));
  const projectsByUser = new Map<string, TeamCollaborator[]>();
  for (const collaborator of collaborators) {
    if (memberIds.has(collaborator.userId)) continue;
    const projects = projectsByUser.get(collaborator.userId) ?? [];
    projects.push(collaborator);
    projectsByUser.set(collaborator.userId, projects);
  }

  const directoryMembers = [
    ...members.map((member) => ({
      kind: "organisation" as const,
      member,
      name: member.name ?? member.email ?? "Member",
    })),
    ...Array.from(projectsByUser.values(), ([person, ...otherProjects]) => ({
      kind: "project" as const,
      person,
      projects: [person, ...otherProjects],
      name: person.userName ?? person.userEmail ?? "Member",
    })),
  ];

  const shownMembers = group === "members"
    ? directoryMembers.filter((entry) => entry.kind === "organisation"
      ? has(query, entry.name, entry.member.email)
      : has(query, entry.name, entry.person.userEmail, ...entry.projects.map((project) => project.projectName)))
      .sort((a, b) => byName(a.name, b.name))
    : [];
  const shownInvites = group === "invites"
    ? invites.filter((i) => has(query, i.email)).sort((a, b) => byName(a.email, b.email))
    : [];
  const shown = group === "members" ? shownMembers.length : shownInvites.length;
  const pageCount = Math.max(1, Math.ceil(shown / PEOPLE_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * PEOPLE_PER_PAGE;
  const pageMembers = shownMembers.slice(start, start + PEOPLE_PER_PAGE);
  const pageInvites = shownInvites.slice(start, start + PEOPLE_PER_PAGE);

  const groups: { value: Group; label: string; count: number }[] = [
    { value: "members", label: "Members", count: directoryMembers.length },
    { value: "invites", label: "Invites", count: invites.length },
  ];

  return (
    <div className="@container space-y-4 rounded-panel border border-zk-border bg-zk-surface p-3 sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div role="group" aria-label="Filter team by group" className={`flex w-fit min-w-0 max-w-full flex-wrap items-center gap-x-0.5 gap-y-1 rounded-panel bg-zk-bg p-1 ${searchOpen ? "col-span-2 @min-[44rem]:col-span-1" : "@min-[44rem]:rounded-full"}`}>
          {groups.map(({ value, label, count }) => (
            <button
              key={value}
              type="button"
              aria-pressed={group === value}
              onClick={() => {
                setGroup(value);
                setPage(1);
              }}
              className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-electric-blue ${
                group === value ? "bg-zk-surface font-semibold text-zk-accent" : "font-medium text-zk-muted hover:text-zk-text"
              }`}
            >
              {label}
              <span className="rounded-full bg-zk-chip px-1.5 py-px text-[11px] font-semibold tabular-nums text-zk-text2">{count}</span>
            </button>
          ))}
        </div>
        <div className={`flex h-10 min-w-0 items-center justify-end rounded-control border border-zk-border bg-zk-surface ${searchOpen ? "col-span-2 w-full focus-within:border-electric-blue @min-[44rem]:col-span-1 @min-[44rem]:w-48" : "w-10"}`}>
          {searchOpen ? (
            <input
              ref={searchInput}
              id={searchId}
              aria-label="Search the team"
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeSearch();
                }
              }}
              placeholder="Search team"
              className="h-full min-w-0 flex-1 rounded-control bg-transparent pl-3 text-sm text-zk-text outline-none"
            />
          ) : null}
          <button
            ref={searchToggle}
            type="button"
            aria-label={searchOpen ? "Close team search" : "Search the team"}
            aria-expanded={searchOpen}
            aria-controls={searchOpen ? searchId : undefined}
            onClick={() => searchOpen ? closeSearch() : setSearchOpen(true)}
            className="inline-flex h-full w-9 shrink-0 items-center justify-center rounded-control text-zk-muted hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {searchOpen ? <path d="m6 6 12 12M18 6 6 18" /> : <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>}
            </svg>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-6">
        {shown === 0 ? (
          <p className="m-0 rounded-panel bg-zk-bg px-4 py-6 text-center text-[13px] text-zk-muted">
            {query.trim()
              ? `No ${group === "members" ? "members" : "invites"} match “${query.trim()}”.`
              : group === "members" ? `No one has joined ${organisationName} yet.` : "No pending invitations."}
          </p>
        ) : null}

        {pageMembers.length > 0 ? (
          <TeamSection id="team-members" title="Members" count={shownMembers.length}>
            {pageMembers.map((entry) => {
              const { name } = entry;
              if (entry.kind === "project") {
                const { person, projects } = entry;
                return (
                  <PersonCard
                    key={person.userId}
                    name={name}
                    image={person.userImage}
                    you={person.userId === viewerId}
                    meta={<Meta parts={[
                      person.userName ? person.userEmail : null,
                      ...projects.map((project) => (
                        <Link key={project.projectId} href={issuesPath(projectRef(project.orgSlug, project.projectSlug), "your_work")} className="font-medium text-zk-accent hover:underline">
                          {project.projectName}
                        </Link>
                      )),
                      <>Joined <LocalTime date={projects[projects.length - 1].createdAt} /></>,
                    ]} />}
                    label="Member"
                    tone={roleTone.member}
                    actions={canManage ? (
                      <ProjectMemberActions
                        userName={name}
                        userId={person.userId}
                        projects={projects}
                        onManageAgents={person.agents.length > 0 ? () => setManagedMemberId(person.userId) : undefined}
                      />
                    ) : null}
                  />
                );
              }
              const { member } = entry;
              const isSelf = member.id === viewerId;
              return (
                <PersonCard
                  key={`m-${member.id}`}
                  name={name}
                  image={member.image}
                  you={isSelf}
                  note={member.joinedAs}
                  meta={<Meta parts={[member.email, <>Joined <LocalTime date={member.joinedAt} /></>]} />}
                  label={member.roleLabel}
                  tone={roleTone[member.role]}
                  actions={
                    <MemberRoleActions
                      layout="menu"
                      organisationId={organisationId}
                      organisationName={organisationName}
                      userId={member.id}
                      userName={name}
                      membershipRole={member.role}
                      siteSuperAdmin={member.siteSuperAdmin}
                      canChangeRoles={canChangeRoles}
                      canRemove={canManage}
                      isSelf={isSelf}
                      ownerCount={ownerCount}
                      onManageAgents={canManage && member.agents.length > 0 ? () => setManagedMemberId(member.id) : undefined}
                    />
                  }
                />
              );
            })}
          </TeamSection>
        ) : null}

        {pageInvites.length > 0 ? (
          <TeamSection id="team-invites" title="Invites" count={shownInvites.length}>
            {pageInvites.map((invite) => (
              <PersonCard
                key={`i-${invite.id}`}
                name={invite.email}
                image={null}
                meta={<Meta parts={[`Invited by ${invite.invitedByName}`, <>Expires <LocalTime date={invite.expiresAt} /></>]} />}
                label="Invited"
                tone="purple"
                actions={
                  canManage ? (
                    <form action={revokeInviteAction} className="inline">
                      <input type="hidden" name="inviteId" value={invite.id} />
                      <ConfirmSubmitButton
                        aria-label={`Revoke the invite for ${invite.email}`}
                        confirm={{
                          title: `Revoke the invite for ${invite.email}?`,
                          body: "Their link stops working at once. You can send a new invite later.",
                          confirmLabel: "Revoke invite",
                        }}
                      >
                        Revoke
                      </ConfirmSubmitButton>
                    </form>
                  ) : null
                }
              />
            ))}
          </TeamSection>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zk-divider pt-3">
        <p className="m-0 text-xs tabular-nums text-zk-muted" aria-live="polite">
          {shown ? `${start + 1}–${Math.min(start + PEOPLE_PER_PAGE, shown)} of ${shown} ${shown === 1 ? "person" : "people"}` : "0 matches"}
        </p>
        {pageCount > 1 ? (
          <nav aria-label="Team pages" className="flex items-center gap-2">
            <Button type="button" variant="secondary" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>
              Previous
            </Button>
            <span className="text-xs tabular-nums text-zk-muted">Page {currentPage} of {pageCount}</span>
            <Button type="button" variant="secondary" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>
              Next
            </Button>
          </nav>
        ) : null}
      </div>
      {managedAgents.length > 0 ? (
        <dialog
          ref={manageAgentsDialog}
          aria-labelledby={manageAgentsTitleId}
          aria-describedby={manageAgentsDescriptionId}
          onClose={() => setManagedMemberId(null)}
          className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
        >
          <div className="flex flex-col gap-5 p-4 sm:gap-6 sm:p-6">
            <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
              <h2 id={manageAgentsTitleId} className="m-0 break-words py-1.5 text-lg font-bold leading-6 text-zk-text">
                Manage agent roles
              </h2>
              <button
                type="button"
                onClick={() => manageAgentsDialog.current?.close()}
                aria-label="Close"
                className="inline-flex size-9 items-center justify-center rounded-full text-zk-muted hover:bg-zk-chip hover:text-zk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
              <p className="col-span-2 m-0 break-words text-sm leading-relaxed text-zk-muted">{managedName}</p>
            </header>
            <ul className="m-0 list-none divide-y divide-zk-divider rounded-panel border border-zk-border p-0">
              {managedAgents.map((agent) => (
                <li key={agent.id} className="grid grid-cols-1 items-start gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center sm:gap-4">
                  <span className="min-w-0 break-words text-sm font-semibold leading-5">{agent.name}</span>
                  <TeamAgentLevelControl
                    agentId={agent.id}
                    agentName={agent.name}
                    level={agent.level}
                    levels={MANAGEABLE_AGENT_LEVELS}
                    organisationId={organisationId}
                    compact
                  />
                </li>
              ))}
            </ul>
            <p id={manageAgentsDescriptionId} className="m-0 text-sm leading-relaxed text-zk-muted">
              Changes save immediately and apply throughout {organisationName}.
            </p>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
