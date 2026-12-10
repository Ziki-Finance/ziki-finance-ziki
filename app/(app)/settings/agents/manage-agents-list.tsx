"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { AgentLevel } from "@prisma/client";
import { AGENT_LEVEL_LABELS } from "@/lib/agents/levels";
import { agentModalHref } from "@/lib/header-nav";
import { AgentFullFigure } from "@/components/agent-avatar";
import { RelativeTime } from "@/components/relative-time";
import { AgentsListMenu } from "./agents-list-menu";
import { AgentActivationButton } from "./agent-activation-button";
import {
  agentsMutedClass,
  agentsSurface,
} from "./agents-ui";

export type ManageAgentItem = {
  id: string;
  name: string;
  /** Its slug: the address of its page. */
  username: string;
  model: string | null;
  level: AgentLevel;
  createdAt: string;
  /** When any of its keys was last used, in any workspace; null if it never connected. */
  lastActiveAt: string | null;
  revokedAt: string | null;
  /** The owner's avatar pick; null wears the automatic robot. */
  avatar: string | null;
  recent: boolean;
  /** Whether it works in the organisation you are in (#user-agents); `level` is its class there. */
  activeHere: boolean;
  /** The organisations it works in, by name. */
  organisations: string[];
  /** Every project it works in: its organisations' projects, less any it was removed from. */
  projects: { id: string; name: string }[];
  /** Its record: issues it claimed, delivered and filed, and its comments. */
  stats: { claimed: number; delivered: number; filed: number; comments: number };
  /** Whether it works in the project you are in. */
  inCurrentProject: boolean;
  /** Its live keys for the organisation you are in. */
  apiKeys: {
    id: string;
    prefix: string;
    apiKey: string | null;
    lastUsedAt: string | null;
  }[];
};

export function ManageAgentsList({
  agents,
  organisation,
  currentProject,
  heading,
  addButton,
}: {
  agents: ManageAgentItem[];
  /** The page's title and line under it, with the search beside them. */
  heading: ReactNode;
  /** The Add Agent button, under the search. */
  addButton: ReactNode;
  /** The organisation you are in: keys and Connect are for it. */
  organisation: { id: string; name: string } | null;
  /** The project you are in (your organisation's default one): an agent not in it can be added. */
  currentProject: { id: string; name: string } | null;
}) {
  const [query, setQuery] = useState("");
  // #1700: deleted agents can no longer do anything, so they stay out of the way until asked for (the ⋯ menu).
  const [showDeleted, setShowDeleted] = useState(false);
  const deletedCount = agents.filter((agent) => agent.revokedAt).length;

  const visible = agents.filter((agent) => {
    // Deleted agents show on their own, when asked for.
    if (Boolean(agent.revokedAt) !== showDeleted) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      agent.name.toLowerCase().includes(q) ||
      (agent.model?.toLowerCase().includes(q) ?? false) ||
      agent.projects.some((project) => project.name.toLowerCase().includes(q)) ||
      AGENT_LEVEL_LABELS[agent.level].toLowerCase().includes(q)
    );
  });

  const legacyCount = agents.reduce(
    (count, agent) => count + agent.apiKeys.filter((key) => !key.apiKey).length,
    0,
  );

  return (
    <div className="space-y-4">

      {/* The page's heading on the left and the search beside it, up top; Add Agent under them, at the right. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        {heading}
        <label className="relative block w-full shrink-0 sm:max-w-xs">
          <span className="sr-only">Search agents</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search agents"
            className="h-11 w-full rounded-full border border-zk-border bg-zk-surface px-4 text-sm text-zk-text placeholder:text-zk-muted focus:border-electric-blue focus:outline-none focus:ring-2 focus:ring-electric-blue/20"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {showDeleted ? (
          <p className="m-0 text-sm font-semibold text-zk-text2">
            Deleted agents ({deletedCount}){" "}
            <button type="button" onClick={() => setShowDeleted(false)} className="ml-1 font-bold text-zk-accent hover:underline">
              Back to your agents
            </button>
          </p>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          {addButton}
          <AgentsListMenu deletedCount={deletedCount} showDeleted={showDeleted} onToggleDeleted={() => setShowDeleted((now) => !now)} />
        </div>
      </div>

      {legacyCount > 0 ? (
        <div className="rounded-panel border border-zk-warn-bd bg-zk-warn-bg/50 px-4 py-3 text-sm text-zk-warn-fg">
          <p className="font-bold">
            {legacyCount} {legacyCount === 1 ? "key" : "keys"} can&apos;t be copied
          </p>
          <p className="mt-0.5 text-xs">
            They were issued before keys could be copied again. Choose More, then Get a new key, for one you can copy;
            the new key stays on the same row.
          </p>
        </div>
      ) : null}

      {visible.length === 0 ? (
        <p className={`${agentsMutedClass} ${agentsSurface} p-6`}>
          {showDeleted
            ? query.trim() ? "No deleted agents match your search." : "No deleted agents."
            : query.trim() && agents.length > deletedCount
              ? "No agents match your search."
              : "No agents yet."}
        </p>
      ) : (
        // A grid of cards: each agent standing on the left, its connection and projects beside it.
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((agent) => (
            // The name's link is stretched over the card, so a click anywhere opens the agent's modal;
            // the buttons sit above it and keep their own clicks.
            <li
              key={agent.id}
              className={`${agentsSurface} group relative flex gap-4 p-5 transition hover:border-electric-blue/50`}
            >
              {/* The agent's whole character, head to toe. */}
              <AgentFullFigure agentId={agent.id} avatar={agent.avatar} height={150} className="self-center" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={agentModalHref(agent.username)}
                    scroll={false}
                    className="break-words text-base font-extrabold text-zk-text after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:text-zk-accent focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-electric-blue"
                  >
                    {agent.name}
                  </Link>
                  {agent.revokedAt ? (
                    <span className="inline-flex items-center rounded-full bg-zk-bad-bg px-2.5 py-0.5 text-xs font-bold text-zk-bad-fg">
                      Deleted
                    </span>
                  ) : null}
                </div>

                {/* Its connection: active in the last day, or disconnected (with when it was last seen). */}
                {agent.revokedAt ? null : (
                  <p
                    className={`inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      agent.recent ? "bg-zk-ok-bg text-zk-ok-fg" : "bg-zk-chip text-zk-text2"
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${agent.recent ? "bg-emerald-500" : "bg-slate-400"}`} aria-hidden />
                    {agent.recent && agent.lastActiveAt ? (
                      <>
                        Active <RelativeTime date={agent.lastActiveAt} />
                      </>
                    ) : agent.lastActiveAt ? (
                      <>
                        Disconnected · last active <RelativeTime date={agent.lastActiveAt} />
                      </>
                    ) : (
                      <>Disconnected</>
                    )}
                  </p>
                )}

                <hr className="my-1 border-zk-divider" />

                {/* Every project it works in. */}
                <p className="text-[11px] font-bold uppercase tracking-wide text-zk-muted">Active in Projects</p>
                {agent.projects.length > 0 ? (
                  <ul aria-label="Projects" className="flex flex-wrap gap-1.5">
                    {agent.projects.map((project) => (
                      <li key={project.id} className="rounded-full bg-zk-chip px-2 py-0.5 text-[11px] font-semibold text-zk-text2">
                        {project.name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-zk-muted">Not in any project</p>
                )}

                {/* Its record at a glance. */}
                <dl className="mt-1 grid grid-cols-4 gap-1.5">
                  {[
                    { label: "Claimed", value: agent.stats.claimed },
                    { label: "Delivered", value: agent.stats.delivered },
                    { label: "Filed", value: agent.stats.filed },
                    { label: "Comments", value: agent.stats.comments },
                  ].map((stat) => (
                    <div key={stat.label} className="flex flex-col-reverse rounded-xl bg-zk-chip/60 px-1 py-1.5 text-center">
                      <dt className="text-[10px] font-semibold text-zk-muted">{stat.label}</dt>
                      <dd className="text-base font-extrabold tabular-nums text-zk-text">{stat.value.toLocaleString()}</dd>
                    </div>
                  ))}
                </dl>

                {/* Above the stretched link: bring it into the project you are in. */}
                <div className="relative z-10 mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {agent.revokedAt ? null : currentProject && organisation && !agent.inCurrentProject && !agent.activeHere ? (
                    <AgentActivationButton
                      agentId={agent.id}
                      agentName={agent.name}
                      organisationId={organisation.id}
                      organisationName={organisation.name}
                      active={false}
                      label={`+ Add to ${currentProject.name}`}
                      className="rounded-full border border-zk-border px-2.5 py-0.5 text-xs font-semibold text-zk-accent transition hover:bg-zk-chip disabled:opacity-50"
                    />
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
