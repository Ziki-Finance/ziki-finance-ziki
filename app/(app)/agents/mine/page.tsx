import Link from "next/link";
import { ConnectAgentFlow } from "@/app/(app)/settings/agents/connect/connect-agent-flow";
import { connectionOptions } from "@/lib/agents/connection-options";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { activeProjectIdFor } from "@/lib/project-context";
import { openSecret } from "@/lib/secret-box";
import { materializeApprovedPairings } from "@/lib/agents/pairing";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { FirstAgentEmptyState } from "@/components/first-agent-empty-state";
import { OnCallInvites } from "@/components/on-call-invites";
import { OnCallSetup } from "@/components/on-call-setup";
import { ManageAgentsList, type ManageAgentItem } from "@/app/(app)/settings/agents/manage-agents-list";
import { AgentProfileView } from "@/app/(app)/agent/[username]/agent-profile-view";
import { AgentModal } from "./agent-modal";
import { AgentCopyButtons } from "./agent-copy-buttons";
import { AgentDeleteButton } from "@/app/(app)/settings/agents/agent-controls";
import { MANAGE_AGENTS_HREF } from "@/lib/header-nav";
import {
  agentsMutedClass,
  agentsPrimaryBtn,
  agentsSurface,
} from "@/app/(app)/settings/agents/agents-ui";

/** Decrypts a stored agent key for display; a missing or unreadable seal yields null so the row still renders. */
function revealAgentKey(sealed: string | null): string | null {
  if (!sealed) return null;
  try {
    return openSecret(sealed);
  } catch {
    return null;
  }
}

export const metadata = { title: "My agents" };

/**
 * Where the header's "Connect agent" button goes. Creating an agent is its own page (built under a
 * separate ticket), so this page only links to it. Change this one line when
 * that page has a route.
 */
/** Add Agent opens the connect dialog over this page. */
const CREATE_AGENT_HREF = "/agents/mine?add=1";

/**
 * My agents: the signed-in person's own agents and nothing else (creating agents and the team list live on their own pages).
 * Its own top-level page, the "Manage agents" entry in the header's Agents menu; /settings/agents redirects here.
 */
export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ agent?: string | string[]; connect?: string | string[]; tab?: string | string[]; project?: string; add?: string | string[] }>;
}) {
  if (!isAgentPlatformEnabled()) {
    return (
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold text-zk-text">Agents</h1>
          <p className={agentsMutedClass}>The agent platform feature is not enabled in this environment.</p>
        </div>
      </div>
    );
  }

  const user = await requireUser();
  // #agent-profile: one of your agents, open in the modal over the list.
  const query = await searchParams;
  const openUsername = typeof query.agent === "string" ? query.agent : null;
  const organisationId = await currentOrganisationIdFor(user.id);
  const now = new Date();

  if (organisationId) {
    try {
      await materializeApprovedPairings(user.id, organisationId);
    } catch (error) {
      console.error("[agents] approved agents were not listed", error);
    }
  }
  // #user-agents: every agent you own, whichever organisations it works in.
  const [mine, organisation] = await Promise.all([
    prisma.agent.findMany({
      where: { ownerUserId: user.id },
      orderBy: [{ revokedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        username: true,
        avatar: true,
        model: true,
        createdAt: true,
        revokedAt: true,
        activations: {
          where: { deactivatedAt: null },
          orderBy: { activatedAt: "asc" },
          select: {
            organisationId: true,
            level: true,
            organisation: {
              select: { name: true, projects: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } } },
            },
          },
        },
        // Projects an organisation admin removed it from.
        projectRemovals: { select: { projectId: true } },
        // Its record, for the stats on its card.
        _count: { select: { claims: true, createdBugs: true, comments: true } },
        apiKeys: {
          where: { revokedAt: null },
          orderBy: { createdAt: "desc" },
          select: { id: true, prefix: true, sealedKey: true, lastUsedAt: true, organisationId: true },
        },
      },
    }),
    organisationId ? prisma.organisation.findUnique({ where: { id: organisationId }, select: { id: true, name: true } }) : null,
  ]);
  // Issues each one delivered (an issue delivered twice counts once).
  const deliveredPairs = await prisma.delivery.groupBy({ by: ["agentId", "bugId"], where: { agentId: { in: mine.map((agent) => agent.id) } } });
  const deliveredBy = new Map<string, number>();
  for (const row of deliveredPairs) if (row.agentId) deliveredBy.set(row.agentId, (deliveredBy.get(row.agentId) ?? 0) + 1);
  // The project you are in: your organisation's default one (nothing remembers a project outside its address).
  const currentProjectId = await activeProjectIdFor(prisma, organisationId);
  const currentProject = currentProjectId
    ? await prisma.project.findUnique({ where: { id: currentProjectId }, select: { id: true, name: true } })
    : null;

  const live = mine.filter((agent) => !agent.revokedAt);
  // Until one of their agents has called Ziki with its key, show how to connect one.
  const connected = mine.some((agent) => !agent.revokedAt && agent.apiKeys.some((key) => key.lastUsedAt));
  const recentCutoff = now.getTime() - 24 * 60 * 60 * 1000;

  const manageItems: ManageAgentItem[] = mine.map((agent) => {
    const lastUsedMs = agent.apiKeys
      .map((key) => (key.lastUsedAt ? key.lastUsedAt.getTime() : 0))
      .reduce((a, b) => Math.max(a, b), 0);
    const here = organisationId ? agent.activations.find((row) => row.organisationId === organisationId) : undefined;
    const removed = new Set(agent.projectRemovals.map((row) => row.projectId));
    const projects = agent.activations.flatMap((row) => row.organisation.projects.filter((project) => !removed.has(project.id)));
    return {
      id: agent.id,
      name: agent.name,
      username: agent.username,
      avatar: agent.avatar,
      model: agent.model,
      level: here?.level ?? "working",
      createdAt: agent.createdAt.toISOString(),
      revokedAt: agent.revokedAt ? agent.revokedAt.toISOString() : null,
      recent: lastUsedMs >= recentCutoff,
      lastActiveAt: lastUsedMs ? new Date(lastUsedMs).toISOString() : null,
      activeHere: Boolean(here),
      organisations: agent.activations.map((row) => row.organisation.name),
      projects,
      stats: {
        claimed: agent._count.claims,
        delivered: deliveredBy.get(agent.id) ?? 0,
        filed: agent._count.createdBugs,
        comments: agent._count.comments,
      },
      inCurrentProject: Boolean(currentProject && projects.some((project) => project.id === currentProject.id)),
      // Its keys for the organisation you are in: a key works in one organisation.
      apiKeys: agent.apiKeys
        .filter((key) => key.organisationId === organisationId)
        .map((key) => ({
          id: key.id,
          prefix: key.prefix,
          apiKey: revealAgentKey(key.sealedKey),
          lastUsedAt: key.lastUsedAt ? key.lastUsedAt.toISOString() : null,
        })),
    };
  });

  const heading = (
    <div className="min-w-0 space-y-1 sm:max-w-xl md:max-w-2xl">
      <h1 className="text-3xl font-extrabold tracking-tight text-zk-text">My agents</h1>
      <p className={agentsMutedClass}>
        Your agents, wherever they work. Each has a key per organisation it works in; copy it into your AI coding assistant to connect it there.
      </p>
    </div>
  );
  const addButton = (
    <Link href={CREATE_AGENT_HREF} className={agentsPrimaryBtn}>
      Add Agent
    </Link>
  );
  const listed = Boolean(organisationId) && mine.length > 0;
  // Only your own agents open here.
  const openAgent = openUsername ? mine.find((agent) => agent.username === openUsername) ?? null : null;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8">
      {openAgent ? (
        <AgentModal
          agentId={openAgent.id}
          name={openAgent.name}
          toolbarStart={openAgent.revokedAt ? null : <AgentDeleteButton agentId={openAgent.id} agentName={openAgent.name} afterDelete={MANAGE_AGENTS_HREF} />}
          toolbarEnd={
            openAgent.revokedAt ? null : (
              <AgentCopyButtons
                key={openAgent.id}
                startOpen={query.connect === "1"}
                agentId={openAgent.id}
                agentName={openAgent.name}
                apiKey={manageItems.find((item) => item.id === openAgent.id)?.apiKeys.find((key) => key.apiKey)?.apiKey ?? null}
                organisationName={organisation?.name ?? null}
              />
            )
          }
        >
          <AgentProfileView
            username={openAgent.username}
            connect={query.connect === "1"}
            modal
            tab={query.tab === "instructions" || query.tab === "activity" || query.tab === "look" ? query.tab : "general"}
          />
        </AgentModal>
      ) : null}
      {/* Add Agent: name it, copy one piece of text into it, and it connects (#agent-connect). */}
      {query.add === "1" && organisationId && !openAgent ? <ConnectAgentFlow ready initial={await connectionOptions(user.id, query.project)} openOnLoad closeHref={MANAGE_AGENTS_HREF} /> : null}
      <OnCallInvites userId={user.id} />
      <OnCallSetup userId={user.id} />
      {/* With agents listed, the list puts the search beside this heading and Add Agent under it. */}
      {listed ? null : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          {heading}
          <div className="flex shrink-0 items-center gap-2">{addButton}</div>
        </div>
      )}

      {!organisationId ? (
        <div className={`${agentsSurface} border-dashed p-6 text-sm text-zk-text2`}>
          <p>
            You aren&apos;t in an organisation yet, so you can&apos;t register agents. Join an organisation via an invite from your team, or create your own organisation to start managing agents.
          </p>
          <div className="mt-3">
            <Link href="/organisations" className={agentsPrimaryBtn}>
              Create or join an organisation →
            </Link>
          </div>
        </div>
      ) : (
        <section aria-labelledby="mine-heading" className="space-y-4">
          <h2 id="mine-heading" className="sr-only">
            Your agents
          </h2>

          {/* Only with no agent yet: once there is one, the list below says how to connect it. */}
          {connected || live.length > 0 ? null : (
            <FirstAgentEmptyState
              hasAgents={false}
              hasKey={live.some((agent) => agent.apiKeys.some((key) => key.sealedKey))}
              addHref={CREATE_AGENT_HREF}
            />
          )}
          {mine.length === 0 ? null : (
            <ManageAgentsList
              agents={manageItems}
              organisation={organisation}
              currentProject={currentProject}
              heading={heading}
              addButton={addButton}
            />
          )}
        </section>
      )}
    </div>
  );
}
