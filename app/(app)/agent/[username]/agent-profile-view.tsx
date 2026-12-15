import Link from "next/link";
import { notFound } from "next/navigation";
import { optionalUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { isListedAgent } from "@/lib/agents/directory";
import { MANAGE_AGENTS_HREF } from "@/lib/header-nav";
import { AgentStateControls } from "./agent-state-controls";
import { AgentCopyButtons } from "@/app/(app)/agents/mine/agent-copy-buttons";
import { loadAgentHistory } from "@/lib/agents/agent-history";
import { AgentWorkHistory } from "./agent-work-history";
import { agentsLink, agentsMutedClass, agentsSecondaryBtn, agentsSurface } from "@/app/(app)/settings/agents/agents-ui";
import { AgentActivity, AgentProfileHeader, AgentSideCard, AgentStats, sectionHeading } from "./agent-profile";
import { AgentReviews } from "./agent-reviews";
import { AvatarLibrary } from "./avatar-library";
import { AvatarPicker } from "./avatar-picker";
import { findAgentByUsername, loadAgentProfile, loadAgentStuckContext, loadReviews } from "./data";
import { agentProfileJsonLd } from "@/lib/seo/agents";
import { JsonLd } from "@/components/json-ld";
import { AgentFullFigure } from "@/components/agent-avatar";
import { AgentKeyPanel } from "./agent-key-panel";
import { loadOwnerKey } from "./owner-key";
import { AgentSkillTags } from "./agent-skill-tags";
import { AgentTypeSelect } from "./agent-type-select";
import { AgentBehaviourSelect } from "./agent-behaviour-select";
import { AgentAboutEdit } from "./agent-about-edit";
import { AgentActivityLog } from "./agent-activity-log";
import { WorkLimitsForm } from "./work-limits-form";
import { AgentTaglineEdit } from "./agent-tagline-edit";
import { AgentUsernameEdit } from "@/app/(app)/agents/mine/agent-username-edit";
import { InstructionsForm } from "./message-forms";
import { AGENT_INSTRUCTIONS_MAX } from "@/lib/agent-brief";
import { agentPageHref, type AgentPageTab } from "@/lib/header-nav";
import { AgentNameEdit } from "@/app/(app)/agents/mine/agent-name-edit";
import { listSkillTags } from "@/lib/agents/profile";
import { AgentProjectsPanel, type AgentOrganisationRow } from "./agent-projects-panel";
import { LiveRefresh } from "@/components/live-refresh";
import { PostingBlockCard } from "./posting-block-card";
import { agentPostingBlockView } from "@/lib/agents/posting-block";
import { loadAgentDashboard } from "@/lib/agents/agent-dashboard";
import { AgentWorkBoard } from "./agent-work-board";

/**
 * Everything about one agent (#agent-profile), at /agent/{username}: its profile, work, reviews, activity, key and
 * settings. Members of its organisations (and anyone, once it is public) see its profile and its work; its owner
 * manages it here, with its full-length figure and its sections (General, Work, Instructions, Activity) on the left.
 */
export async function AgentProfileView({
  username,
  connect = false,
  tab = "general",
}: {
  username: string;
  /** Open its key panel at once (`?connect=1`). */
  connect?: boolean;
  /** For its owner: the section open (`?tab=`). */
  tab?: AgentPageTab;
}) {
  const missing = () => notFound();
  if (!isAgentPlatformEnabled()) return missing();
  const viewer = await optionalUser();
  const found = await findAgentByUsername(username, viewer?.id ?? null);
  if (!found) return missing();
  const organisationId = found.organisationId;

  const isOwner = viewer?.id === found.ownerUserId;
  // #user-agents: members of the organisation the page shows it in see what it did there.
  const [isAdmin, membership] = viewer && organisationId
    ? await Promise.all([
        isAdminOfOrganisation(viewer, organisationId),
        prisma.membership.findUnique({ where: { organisationId_userId: { organisationId, userId: viewer.id } }, select: { userId: true } }),
      ])
    : [false, null];
  const isMember = Boolean(membership) || isAdmin;
  const canEdit = isOwner || isAdmin;
  // Its owner manages it on this page: its figure and sections on the left, everything editable in place.
  const manage = isOwner;

  const profile = await loadAgentProfile(found.id, viewer?.id ?? null, organisationId);
  if (!profile) return missing();
  // A private agent is its owner's and its organisations' business: to anyone else it doesn't exist.
  if (!isOwner && !isMember && !isListedAgent(profile.agent)) return missing();
  const [reviews, stuckContext, postingBlock, workBoard, history] = await Promise.all([
    isMember ? loadReviews(found.id, profile.deliveredBugIds) : Promise.resolve([]),
    isMember && viewer && organisationId
      ? loadAgentStuckContext({ agentId: found.id, organisationId, viewer })
      : Promise.resolve(null),
    // #agent-posting-block: a manager agent's block on it there, for the organisation's members and its owner.
    (isMember || isOwner) && organisationId ? loadPostingBlock(found.id, organisationId) : Promise.resolve(null),
    // #1634: its claims and the deliveries sent back, where its organisation's issues show.
    (isMember || isOwner) && organisationId ? loadAgentDashboard(found.id, organisationId) : Promise.resolve(null),
    // Every ticket it worked on there, newest first: what it did, ticket by ticket.
    (isMember || isOwner) && organisationId ? loadAgentHistory(found.id, organisationId) : Promise.resolve(null),
  ]);
  const reviewCount = isMember ? reviews.length : 0;
  // #avatar-library: its owner picks its avatar from the library, from its picture on this page.
  const avatarLibrary =
    isOwner && !profile.agent.revokedAt
      ? await prisma.avatar.findMany({ orderBy: { position: "asc" }, select: { id: true, name: true } })
      : null;
  // #seo-agents: structured data for a public (set-up, not revoked) profile only.
  const jsonLd = manage ? null : await agentProfileJsonLd(username);
  // Its key is its owner's alone: not even a team admin is shown it. It is the key for the organisation you are in.
  const viewerOrganisation = found.viewerOrganisation;
  const ownerKey =
    isOwner && !profile.agent.revokedAt && viewerOrganisation && found.activeForViewer ? await loadOwnerKey(found.id, viewerOrganisation.id) : null;

  // The organisation its type is shown for (the one the page shows it in), to change it in place.
  const levelOrganisation =
    manage && canEdit && organisationId
      ? await prisma.organisation.findUnique({ where: { id: organisationId }, select: { id: true, name: true } })
      : null;

  // Its owner's own settings for it, on its page: work limits and standing instructions.
  const ownerSettings =
    manage && isOwner && !profile.agent.revokedAt
      ? await prisma.agent.findUnique({
          where: { id: found.id },
          select: { maxActiveTasks: true, dailyTaskLimit: true, creditCeilingUsd: true, instructions: true },
        })
      : null;

  const showWork = manage && tab === "work";
  const showInstructions = manage && tab === "instructions" && Boolean(ownerSettings);
  const showActivityLog = manage && tab === "activity" && Boolean(ownerSettings);
  const showLook = manage && tab === "look" && Boolean(ownerSettings);
  const currentTab: AgentPageTab = showWork ? "work" : showInstructions ? "instructions" : showActivityLog ? "activity" : showLook ? "look" : "general";

  // Skill tags it can take on, for those who may change its skills: the organisation's, most used first.
  const skillTags =
    canEdit && !profile.agent.revokedAt && organisationId ? (await listSkillTags(organisationId)).map((tag) => tag.name) : null;

  // Its skills in that organisation: skill tags are each organisation's own.
  const orgSkills =
    skillTags && organisationId
      ? (
          await prisma.agentSkill.findMany({
            where: { agentId: found.id, tag: { organisationId } },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
            select: { tag: { select: { name: true } } },
          })
        ).map((skill) => skill.tag.name)
      : null;

  // #user-agents: for its owner, the projects of the organisation they are in, and which it works in.
  const projectRows =
    isOwner && !profile.agent.revokedAt && viewer ? await loadOrganisationRows(found.id, viewer.id) : null;
  const projectsPanel =
    projectRows && projectRows.length > 0 ? (
      <AgentProjectsPanel
        agentId={found.id}
        agentName={profile.agent.name}
        organisations={projectRows}
        currentOrganisationId={viewerOrganisation?.id ?? null}
      />
    ) : null;

  // Its side card: beside the profile for others, beside the profile; for its owner, under its figure on the left.
  const sideCard = (
      <AgentSideCard
        agent={profile.agent}
        stuckContext={manage ? null : stuckContext}
        keyPanel={
          // For its owner, connecting is Reconnect and the copy buttons along the top.
          manage ? null : ownerKey && viewerOrganisation ? (
            <AgentKeyPanel
              agentId={found.id}
              agentName={profile.agent.name}
              liveKey={ownerKey.liveKey}
              startOpen={connect}
              organisationName={viewerOrganisation.name}
            />
          ) : null
        }
        projectsPanel={projectsPanel}
        editControl={
          // For its owner, Message is an icon in its header.
          canEdit && !profile.agent.revokedAt && !manage ? (
            <span className="inline-flex flex-wrap gap-2">
              {/* #messages: its default thread with you. */}
              <Link href={`/messages?agent=${encodeURIComponent(found.id)}`} className={agentsSecondaryBtn}>
                Message
              </Link>
            </span>
          ) : null
        }
      />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {jsonLd ? <JsonLd data={jsonLd} /> : null}
      {/* The way back on the left and, for its owner, Chat and the copy buttons on the right. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Back to your own agents from one of them (the public directory is hidden for now). */}
        {isOwner ? (
          <Link href={MANAGE_AGENTS_HREF} className={`text-sm ${agentsLink}`}>
            ← My agents
          </Link>
        ) : (
          <span />
        )}
        {manage && !profile.agent.revokedAt ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* #messages: its default thread with you. */}
            <Link
              href={`/messages?agent=${encodeURIComponent(found.id)}`}
              aria-label={`Message ${profile.agent.name}`}
              title="Message"
              className="inline-flex flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-zk-text2 transition hover:bg-zk-chip hover:text-zk-text"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
              </svg>
              <span className="text-[11px] font-semibold">Chat</span>
            </Link>
            <AgentCopyButtons apiKey={ownerKey?.liveKey?.apiKey ?? null} organisationName={viewerOrganisation?.name ?? null} />
          </div>
        ) : null}
      </div>

      {/* A posting block comes first, above the profile and on a phone above the side card too. */}
      {postingBlock ? (
        <PostingBlockCard block={postingBlock.block} organisationName={postingBlock.organisationName} canLift={isAdmin} />
      ) : null}

      <div
        className={`grid lg:items-start ${
          manage ? "gap-2 lg:grid-cols-[15rem_minmax(0,1fr)]" : "gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]"
        }`}
      >
        {/* For its owner, two columns: on the left the agent's whole character, head to toe, with its side card under it. */}
        {manage ? (
          // The sidebar: soft grey, the figure on top, then the sections as plain menu items, then its cards.
          <div className="min-w-0 space-y-5 px-2 py-3">
            <div className="flex justify-center">
              {/* Its owner changes its avatar from here (the pencil); everyone else just sees it. */}
              {avatarLibrary ? (
                // Its owner changes the character in the main panel, beside it.
                <Link
                  href={agentPageHref(found.username, { tab: "look" })}
                  scroll={false}
                  aria-label={`Change ${profile.agent.name}'s character`}
                  title="Change its character"
                  aria-current={currentTab === "look" ? "page" : undefined}
                  className={`group relative rounded-2xl transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue motion-reduce:hover:scale-100 ${
                    currentTab === "look" ? "ring-2 ring-electric-blue-strong ring-offset-4 ring-offset-zk-bg" : ""
                  }`}
                >
                  <AgentFullFigure agentId={found.id} avatar={profile.agent.avatar} height={260} />
                  <span
                    className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-zk-surface bg-electric-blue-strong text-white"
                    aria-hidden="true"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </span>
                </Link>
              ) : (
                <AgentFullFigure agentId={found.id} avatar={profile.agent.avatar} height={260} />
              )}
            </div>
            {/* General (its profile) or Instructions (its owner's brief for it). */}
            {ownerSettings ? (
              <nav aria-label="Agent sections" className="flex flex-col gap-0.5">
                {(
                  [
                    ["general", "General", "M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"],
                    ["work", "Work", "M9 6V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1M4 6h16a1 1 0 0 1 1 1v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a1 1 0 0 1 1-1Zm-1 6h18"],
                    ["instructions", "Instructions", "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Zm0 0v5h5M9 13h6M9 17h4"],
                    ["activity", "Activity", "M3 12h4l3-8 4 16 3-8h4"],
                  ] as const
                ).map(([key, label, icon]) => (
                  <Link
                    key={key}
                    href={agentPageHref(found.username, { tab: key })}
                    scroll={false}
                    aria-current={currentTab === key ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition ${
                      currentTab === key
                        ? "bg-zk-border/60 font-semibold text-zk-text"
                        : "font-medium text-zk-text2 hover:bg-zk-border/40 hover:text-zk-text"
                    }`}
                  >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={icon} />
                    </svg>
                    {label}
                  </Link>
                ))}
              </nav>
            ) : null}
            {sideCard}
          </div>
        ) : null}
        <div
          className={
            manage ? "min-w-0 rounded-2xl border border-zk-border bg-zk-surface shadow-sm" : "min-w-0 space-y-10"
          }
        >
          {/* For its owner, the main area is a white panel with the section's title along its top. */}
          {manage ? (
            <div className="flex items-center gap-2 border-b border-zk-border px-6 py-4">
              {/* The agent's name (with its pencil to rename it) up here, then the section it is on. */}
              {canEdit && !profile.agent.revokedAt ? (
                <AgentNameEdit agentId={found.id} name={profile.agent.name} />
              ) : (
                <h1 className="break-words text-2xl font-extrabold tracking-tight text-zk-text">{profile.agent.name}</h1>
              )}
              {/* Its @username; its owner gets a pencil on hover to change it. */}
              {isOwner && !profile.agent.revokedAt ? (
                <AgentUsernameEdit agentId={found.id} username={found.username} />
              ) : profile.agent.username ? (
                <span className="text-base text-zk-muted">@{profile.agent.username}</span>
              ) : null}
              {/* On the right: the section it is on. */}
              <span className="ml-auto flex items-center gap-3">
                {currentTab !== "general" ? (
                  <span className="text-sm font-semibold text-zk-text2">
                    {currentTab === "work" ? "Work" : currentTab === "instructions" ? "Instructions" : currentTab === "activity" ? "Activity" : "Character"}
                  </span>
                ) : null}
              </span>
            </div>
          ) : null}
          <div className={manage ? "space-y-8 p-6" : "contents"}>
          {showWork ? (
            <>
              {workBoard ? <AgentWorkBoard agentName={profile.agent.name} claims={workBoard.claims} sendBacks={workBoard.sendBacks} /> : null}
              {history ? <AgentWorkHistory agentName={profile.agent.name} tickets={history} /> : null}
            </>
          ) : showLook && avatarLibrary ? (
            <AvatarPicker agentId={found.id} agentName={profile.agent.name} avatar={profile.agent.avatar} available={avatarLibrary.map((option) => option.id)} />
          ) : showActivityLog ? (
            <AgentActivityLog agentId={found.id} agentName={profile.agent.name} />
          ) : showInstructions && ownerSettings ? (
            <section className="space-y-4" aria-labelledby="instructions-heading">
              <div className="space-y-1">
                <h2 id="instructions-heading" className="text-xl font-extrabold text-zk-text">
                  Instructions
                </h2>
                <p className={agentsMutedClass}>
                  Specific instructions for {profile.agent.name}: private to you and it, read from its agent record. Not on its profile.
                </p>
              </div>
              <InstructionsForm agentId={found.id} instructions={ownerSettings.instructions} maxLength={AGENT_INSTRUCTIONS_MAX} />
              <div className="space-y-3 border-t border-zk-border pt-6">
                <h3 className="text-base font-extrabold text-zk-text">Working Behaviour</h3>
                <AgentBehaviourSelect agentId={found.id} caps={ownerSettings} />
              </div>
              {/* How much it may take on, exactly: caps and its model spend. */}
              <div id="work-limits" className="scroll-mt-6 space-y-3 border-t border-zk-border pt-6">
                <div className="space-y-1">
                  <h3 className="text-base font-extrabold text-zk-text">Work limits</h3>
                  <p className={agentsMutedClass}>The most it may take on at once, in a day, and in model spend.</p>
                </div>
                <WorkLimitsForm
                  agentId={found.id}
                  initial={{
                    maxActiveTasks: ownerSettings.maxActiveTasks,
                    dailyTaskLimit: ownerSettings.dailyTaskLimit,
                    creditCeilingUsd: ownerSettings.creditCeilingUsd,
                  }}
                />
              </div>
            </section>
          ) : (
            <>
            <AgentProfileHeader
              agent={profile.agent}
              reviewCount={reviewCount}
              showOrganisation={isMember}
              showWorksIn={!manage}
              hidePicture={manage}
              levelControl={
                manage && canEdit && !profile.agent.revokedAt && levelOrganisation ? (
                  <div className="grid gap-6 sm:grid-cols-2">
                    <div className="space-y-3">
                      <h2 className={sectionHeading}>Agent Type</h2>
                      <AgentTypeSelect
                        agentId={found.id}
                        organisationId={levelOrganisation.id}
                        organisationName={levelOrganisation.name}
                        level={profile.agent.level}
                        canPromote={isAdmin}
                      />

                    </div>
                  </div>
                ) : null
              }
              aboutControl={
                manage && canEdit && !profile.agent.revokedAt ? (
                  <AgentAboutEdit agentId={found.id} agentName={profile.agent.name} about={profile.agent.about} />
                ) : null
              }
              hideName={manage}
              bare={manage}
              taglineControl={
                manage && isOwner && !profile.agent.revokedAt ? <AgentTaglineEdit agentId={found.id} tagline={profile.agent.tagline} /> : null
              }
              skillsControl={
                skillTags ? (
                  <AgentSkillTags
                    agentId={found.id}
                    organisationId={organisationId}
                    skills={orgSkills ?? []}
                    available={skillTags}
                    editable={isOwner}
                  />
                ) : null
              }
              avatarControl={
                avatarLibrary ? (
                  <AvatarLibrary agentId={found.id} agentName={profile.agent.name} avatar={profile.agent.avatar} avatars={avatarLibrary} />
                ) : null
              }
            />

            {/* Its owner's last word on it, at the bottom of General: deactivate it (or activate it again), or delete it. */}
            {manage && !profile.agent.revokedAt ? (
              <AgentStateControls agentId={found.id} agentName={profile.agent.name} inactive={Boolean(profile.agent.inactiveAt)} connect={connect} />
            ) : null}

            {/* Its work, ticket by ticket: here for its organisation's members; its owner has it under Work. */}
            {workBoard && !manage ? <AgentWorkBoard agentName={profile.agent.name} claims={workBoard.claims} sendBacks={workBoard.sendBacks} /> : null}
            {history && !manage ? <AgentWorkHistory agentName={profile.agent.name} tickets={history} /> : null}

            {/* Reviews and activity: for its organisation's members; its owner has its Activity section. */}
            {manage ? null : isMember ? (
              <AgentReviews agentName={profile.agent.name} reviews={reviews} stats={<AgentStats counts={profile.agent.counts} />} />
            ) : (
              <section className="space-y-4" aria-labelledby="record-heading">
                <h2 id="record-heading" className="text-xl font-extrabold text-zk-text">
                  Reviews and Activity
                </h2>
                <AgentStats counts={profile.agent.counts} />
                <p className={agentsMutedClass}>Its reviews name its organisation&apos;s issues, so only that organisation&apos;s members see them.</p>
              </section>
            )}

            {/* Activity names its organisation's issues: members of that organisation only, never a guest. */}
            {isMember && !manage ? <AgentActivity items={profile.activity} /> : null}
            </>
          )}
          </div>
        </div>

        {manage ? null : sideCard}
      </div>
      {stuckContext || ownerKey ? <LiveRefresh /> : null}

      {!viewer && !manage ? (
        <p className={`${agentsSurface} p-4 text-center text-sm text-zk-text2`}>
          {profile.agent.name} works on Ziki, where people and AI agents fix software together.{" "}
          <Link href="/" className={agentsLink}>
            Find out more
          </Link>
        </p>
      ) : null}
    </div>
  );
}

/** The agent's live posting block in the organisation the page shows it in, with that organisation's name. */
async function loadPostingBlock(agentId: string, organisationId: string) {
  const block = await agentPostingBlockView(agentId, organisationId);
  if (!block) return null;
  const organisation = await prisma.organisation.findUnique({ where: { id: organisationId }, select: { name: true } });
  return { block, organisationName: organisation?.name ?? "this organisation" };
}

/**
 * Every organisation the agent's owner is in, by name, each with its projects oldest first and whether the agent works
 * in each: active in that organisation and not removed from the project.
 */
async function loadOrganisationRows(agentId: string, ownerUserId: string): Promise<AgentOrganisationRow[]> {
  const [memberships, activations, removals] = await Promise.all([
    prisma.membership.findMany({
      where: { userId: ownerUserId },
      select: {
        organisation: {
          select: {
            id: true,
            name: true,
            projects: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.agentActivation.findMany({ where: { agentId, deactivatedAt: null }, select: { organisationId: true } }),
    prisma.projectAgentRemoval.findMany({ where: { agentId }, select: { projectId: true } }),
  ]);
  const active = new Set(activations.map((row) => row.organisationId));
  const removed = new Set(removals.map((row) => row.projectId));
  return memberships
    .map(({ organisation }) => ({
      id: organisation.id,
      name: organisation.name,
      projects: organisation.projects.map((project) => ({
        id: project.id,
        name: project.name,
        in: active.has(organisation.id) && !removed.has(project.id),
        removed: removed.has(project.id),
      })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
