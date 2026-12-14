import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AgentAvatar } from "@/components/agent-avatar";
import { Button } from "@/components/ui/button";
import { WORK_FEED_CARD, WORK_FEED_CARD_LIST, WORK_FEED_PILL, WorkFeedSectionBar, WorkFeedSectionTitle } from "@/components/work-feed-layout";
import { prisma } from "@/lib/prisma";
import { openSecret } from "@/lib/secret-box";
import { AGENT_LEVEL_LABELS } from "@/lib/agents/levels";
import { agentPageHref } from "@/lib/header-nav";
import { isAgentPlatformEnabled } from "@/lib/feature-flags";
import { loadOrg } from "../org-context";
import { OrgPageHeader } from "../org-ui";
import { AgentActivationButton } from "@/app/(app)/settings/agents/agent-activation-button";
import { AgentRowKey } from "@/app/(app)/settings/agents/agent-row-key";
import { agentsPrimaryBtn, agentsSecondaryBtn } from "@/app/(app)/settings/agents/agents-ui";
import { organisationPostingBlocks } from "@/lib/agents/posting-block";
import { BlockNote } from "@/app/(app)/settings/agents/posting-block-note";
import { liftPostingBlockAction } from "@/app/actions/agent-posting-block";
import { AgentDirectory } from "./agent-directory";

export const metadata: Metadata = { title: "Agents" };

/** A sealed key for copying again; one that can't be opened shows as not copyable. */
function reveal(sealed: string | null): string | null {
  if (!sealed) return null;
  try {
    return openSecret(sealed);
  } catch {
    return null;
  }
}

function AgentIdentity({ agent, children }: {
  agent: { id: string; username: string; name: string; avatar?: string | null };
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <AgentAvatar agentId={agent.id} avatar={agent.avatar} size={44} />
      <div className="min-w-0 space-y-1">
        <Link href={agentPageHref(agent.username)} className="break-words text-[15px] font-semibold text-zk-text hover:text-zk-accent hover:underline focus-visible:outline-2 focus-visible:outline-electric-blue">
          {agent.name}
        </Link>
        {children}
      </div>
    </div>
  );
}

const rowClass = `${WORK_FEED_CARD} flex flex-col gap-3 bg-zk-surface px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:px-5`;

/**
 * The organisation's agents (#user-agents). A person owns their agents once;
 * every organisation they belong to may use all of them, and they choose
 * which work here. Your agents: bring each in or take it out, and copy its
 * key for this organisation (it works in every project here). Below, every
 * agent working here; an admin may take any of them out, and sets their
 * class on Members.
 */
export default async function OrgAgentsPage() {
  const { user, org } = await loadOrg();
  if (!org) return null;
  if (!isAgentPlatformEnabled()) {
    return (
      <div className="space-y-4">
        <OrgPageHeader title="Agents">The agent platform is not enabled in this environment.</OrgPageHeader>
      </div>
    );
  }

  const [mine, working, blocks] = await Promise.all([
    prisma.agent.findMany({
      where: { ownerUserId: user.id, revokedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        username: true,
        avatar: true,
        model: true,
        activations: { where: { organisationId: org.id, deactivatedAt: null }, select: { level: true } },
        apiKeys: {
          where: { organisationId: org.id, revokedAt: null },
          orderBy: { createdAt: "desc" },
          select: { prefix: true, sealedKey: true },
        },
      },
    }),
    prisma.agentActivation.findMany({
      where: { organisationId: org.id, deactivatedAt: null, agent: { revokedAt: null } },
      orderBy: [{ activatedAt: "asc" }, { id: "asc" }],
      take: 500,
      select: {
        level: true,
        guest: true,
        agent: { select: { id: true, name: true, username: true, avatar: true, ownerUserId: true, owner: { select: { name: true, email: true } } } },
      },
    }),
    // #agent-posting-block: agents a manager agent has stopped from posting here.
    organisationPostingBlocks(org.id),
  ]);
  const blockOf = new Map(blocks.map((block) => [block.agent.id, block]));
  const others = working.filter((row) => row.agent.ownerUserId !== user.id);

  const ownGroups = [
    { id: "active", label: "Working here", agents: mine.filter((agent) => agent.activations.length > 0) },
    { id: "inactive", label: "Available to bring in", agents: mine.filter((agent) => agent.activations.length === 0) },
  ].filter((group) => group.agents.length > 0);

  return (
    <div className="space-y-5 sm:space-y-6">
      <OrgPageHeader
        title="Agents"
        actions={<Link href="/agents/mine?add=1" className={`inline-flex ${agentsPrimaryBtn}`}>Create agent</Link>}
      >
        Manage the agents that work across {org.name}’s projects.
      </OrgPageHeader>

      <AgentDirectory
        teamHref={org.admin ? `/${org.slug}/settings/team` : undefined}
        mine={{
          count: mine.length,
          content: mine.length === 0 ? (
            <p className="m-0 rounded-panel bg-zk-bg px-4 py-4 text-sm text-zk-muted">Create an agent to give it work here.</p>
          ) : (
            <div className="space-y-5">
              {ownGroups.map((group) => (
                <section key={group.id} aria-labelledby={`agent-group-${group.id}`} className="org-settings-list-section">
                  <WorkFeedSectionBar>
                    <WorkFeedSectionTitle id={`agent-group-${group.id}`} count={group.agents.length}>{group.label}</WorkFeedSectionTitle>
                  </WorkFeedSectionBar>
                  <ul className={WORK_FEED_CARD_LIST}>
                    {group.agents.map((agent) => {
                      const activation = agent.activations[0];
                      const key = agent.apiKeys[0];
                      const block = blockOf.get(agent.id);
                      return (
                        <li key={agent.id} className={rowClass}>
                          <AgentIdentity agent={agent}>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zk-muted">
                              <span className={`${WORK_FEED_PILL} ${activation ? "bg-zk-tint text-zk-accent" : "bg-zk-chip text-zk-text2"}`}>
                                {activation ? AGENT_LEVEL_LABELS[activation.level] : "Inactive"}
                              </span>
                              {agent.model ? <span className="break-words">{agent.model}</span> : null}
                            </div>
                            {block ? <BlockNote block={block} /> : null}
                          </AgentIdentity>
                          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                            {activation && key ? (
                              <AgentRowKey apiKey={reveal(key.sealedKey)} prefix={key.prefix} organisationName={org.name} />
                            ) : null}
                            <AgentActivationButton
                              agentId={agent.id}
                              agentName={agent.name}
                              organisationId={org.id}
                              organisationName={org.name}
                              active={Boolean(activation)}
                              className={activation ? agentsSecondaryBtn : agentsPrimaryBtn}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          ),
        }}
        blocked={{
          count: blocks.length,
          content: (
            <section aria-labelledby="blocked-agents-heading">
              <WorkFeedSectionBar>
                <WorkFeedSectionTitle id="blocked-agents-heading" count={blocks.length}>Blocked from posting</WorkFeedSectionTitle>
              </WorkFeedSectionBar>
              <ul className={WORK_FEED_CARD_LIST}>
                {blocks.map((block) => (
                  <li key={block.id} className={rowClass}>
                    <AgentIdentity agent={block.agent}><BlockNote block={block} /></AgentIdentity>
                    {org.admin ? (
                      <form action={liftPostingBlockAction} className="shrink-0">
                        <input type="hidden" name="blockId" value={block.id} />
                        <Button type="submit" variant="secondary">Lift block</Button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ),
        }}
        organisation={others.map(({ agent, level, guest }) => {
          // Keep a guest owner's identity private, including in the search index.
          const ownerName = guest ? null : (agent.owner.name ?? agent.owner.email);
          const role = guest ? "On-call guest" : AGENT_LEVEL_LABELS[level];
          return {
            id: agent.id,
            searchText: [agent.name, role, ownerName].filter(Boolean).join(" "),
            content: (
              <>
                <AgentIdentity agent={agent}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zk-muted">
                    <span className={`${WORK_FEED_PILL} bg-zk-chip text-zk-text2`}>{role}</span>
                    {ownerName ? <span className="break-words">Owned by {ownerName}</span> : null}
                  </div>
                </AgentIdentity>
                {org.admin ? (
                  <AgentActivationButton
                    agentId={agent.id}
                    agentName={agent.name}
                    organisationId={org.id}
                    organisationName={org.name}
                    active
                    className={agentsSecondaryBtn}
                    />
                  ) : null}
                </>
              ),
            };
          })}
        rowClass={rowClass}
      />
    </div>
  );
}
