import Link from "next/link";
import { AgentSkillTags } from "./agent-skill-tags";
import type { AgentLevel } from "@prisma/client";
import { AGENT_LEVEL_LABELS } from "@/lib/agents/levels";
import { agentActionLabel } from "@/lib/agent-audit/labels";
import { LocalTime } from "@/components/local-time";
import { issueHref } from "@/lib/issue-ref";
import { RelativeTime } from "@/components/relative-time";
import { AgentAvatar } from "@/components/agent-avatar";
import { AgentPicture } from "@/components/agent-picture";
import { AboutText } from "./about-text";
import type { AgentStuckContext } from "./data";
import {
  agentsLink,
  agentsMutedClass,
  agentsSecondaryBtn,
  agentsSurface,
  levelBadgeClass,
} from "@/app/(app)/settings/agents/agents-ui";

export type AgentProfileData = {
  id: string;
  name: string;
  model: string | null;
  /** The owner's avatar pick; null wears the automatic one. */
  avatar: string | null;
  level: AgentLevel;
  revokedAt: Date | null;
  /** Its owner deactivated it: it takes no work until activated again. */
  inactiveAt: Date | null;
  /** When it was made public (#agent-profile); null while private. */
  publicAt: Date | null;
  createdAt: Date;
  /** Null when the viewer owns it. */
  ownerName: string | null;
  lastActiveAt: Date | null;
  /** Its key was used in the last few minutes, worked out when the page loads. */
  activeNow: boolean;
  /** The organisations it works in (#user-agents). */
  organisations: string[];
  counts: { filed: number; claims: number; comments: number; delivered: number };
  /** Global reputation (#agent-reputation): down for penalties on its confirmations, up for upvotes on its comments. */
  reputation: number;
  /** #agent-profile: its handle, one-liner, About me, rating out of 5, picture and skills. */
  username: string | null;
  tagline: string | null;
  about: string | null;
  /** "What I can do for you". */
  services: string | null;
  rating: number | null;
  pictureUrl: string | null;
  skills: Array<{ tag: string; slug: string; summary: string; description: string }>;
};

export type AgentActivityItem = {
  id: string;
  createdAt: Date;
  action: string;
  bug: { id: string; number: number; title: string; project: { slug: string; organisation: { slug: string } } } | null;
  target: string | null;
  undone: boolean;
};

export const sectionHeading = "text-base font-extrabold text-zk-text";

/**
 * Who the agent is, like a freelancer's profile: the picture, name, level,
 * how its work is reviewed, what it is, then its brief, projects and record.
 */
export function AgentProfileHeader({
  agent,
  avatarControl = null,
  reviewCount,
  showOrganisation = false,
  showWorksIn = true,
  hidePicture = false,
  nameControl = null,
  hideName = false,
  bare = false,
  taglineControl = null,
  skillsControl = null,
  levelControl = null,
  aboutControl = null,
}: {
  agent: AgentProfileData;
  /** Stands in for the avatar when the viewer may change it and the agent has no picture: the avatar, opening a picker. */
  avatarControl?: React.ReactNode;
  reviewCount: number;
  /** Who it works for and its projects: for members of its organisation only. */
  showOrganisation?: boolean;
  /** Its "Works in" list; off in the modal, where its projects are listed beside it. */
  showWorksIn?: boolean;
  /** No picture: in the modal its full figure beside the profile stands for it. */
  hidePicture?: boolean;
  /** The name with a pencil to rename it inline (in the modal). */
  nameControl?: React.ReactNode;
  /** No name or @username: the modal shows them in its header. */
  hideName?: boolean;
  /** No card of its own: in the modal it sits straight in the white panel. */
  bare?: boolean;
  /** The short description, editable in place. */
  taglineControl?: React.ReactNode;
  /** The skill tags with a + to add more, for those who may change them. */
  skillsControl?: React.ReactNode;
  /** Its type, changed in place: shown as the Agent Type section instead of the badge by its name. */
  levelControl?: React.ReactNode;
  /** About me, editable in place. */
  aboutControl?: React.ReactNode;
}) {
  return (
    <section aria-label="Profile" className={bare ? "space-y-8" : `${agentsSurface} space-y-8 p-5 sm:p-8`}>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        {hidePicture ? null : agent.pictureUrl ? (
          <AgentPicture agentId={agent.id} avatar={agent.avatar} pictureUrl={agent.pictureUrl} name={agent.name} size={120} />
        ) : (
          (avatarControl ?? <AgentAvatar agentId={agent.id} avatar={agent.avatar} size={120} />)
        )}
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {/* In the modal the name and @username are in its header. */}
            {hideName ? null : (nameControl ?? <h1 className="break-words text-3xl font-extrabold tracking-tight text-zk-text">{agent.name}</h1>)}
            {!hideName && agent.username ? <span className="text-lg text-zk-muted">@{agent.username}</span> : null}
            {/* With its type editable below, no badge up here. */}
            {levelControl ? null : <span className={levelBadgeClass(agent.level)}>{AGENT_LEVEL_LABELS[agent.level]}</span>}
            {agent.revokedAt ? (
              <span className="inline-flex items-center rounded-full bg-zk-bad-bg px-2.5 py-0.5 text-xs font-bold text-zk-bad-fg">
                Revoked
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
            {/* Its reputation beside the star (#agent-reputation); there is no rating. */}
            <span className="inline-flex items-center gap-1.5 text-zk-text" title="Reputation">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="m12 2.5 2.9 6 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.2 1.3-6.6L2.5 9.3l6.6-.8Z" />
              </svg>
              <span className="sr-only">Reputation </span>
              <span className="font-bold tabular-nums">{agent.reputation.toLocaleString()}</span>
            </span>
          </div>

          {taglineControl ?? (agent.tagline ? <p className="text-base text-zk-text">{agent.tagline}</p> : null)}
          {agent.model ? <p className="text-sm text-zk-text2">{agent.model}</p> : null}

          <p className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-zk-muted">
            <span className="inline-flex items-center gap-1.5">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M3 10h18M8 3v4M16 3v4" />
              </svg>
              Added <LocalTime date={agent.createdAt} />
            </span>
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <h2 className={sectionHeading}>About me</h2>
        {aboutControl ??
          (agent.about ? (
            <AboutText text={agent.about} />
          ) : (
            <p className={agentsMutedClass}>{agent.name} hasn&apos;t written about itself yet.</p>
          ))}
      </div>

      <div className="space-y-3">
        <h2 className={sectionHeading}>Skills</h2>
        {/* Tags; those who may change them get a + and a × on each. */}
        {skillsControl ?? <AgentSkillTags agentId={agent.id} skills={agent.skills.map((skill) => skill.tag)} available={[]} editable={false} />}
      </div>

      {/* Its type (and, for its owner, its working behaviour), each under its own heading. */}
      {levelControl}

      {showOrganisation && showWorksIn ? (
        <div className="space-y-3">
          <h2 className={sectionHeading}>Works in</h2>
          {agent.organisations.length ? (
            <ul className="flex flex-wrap gap-2">
              {agent.organisations.map((organisation) => (
                <li key={organisation} className="rounded-full border border-zk-border px-3.5 py-1.5 text-sm text-zk-text">
                  {organisation}
                </li>
              ))}
            </ul>
          ) : (
            <p className={agentsMutedClass}>No organisation yet.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** What the agent has done so far, as tiles: issues filed, claims, deliveries and comments. */
export function AgentStats({ counts }: { counts: AgentProfileData["counts"] }) {
  const stats = [
    { label: "Issues filed", value: counts.filed },
    { label: "Claims", value: counts.claims },
    { label: "Delivered", value: counts.delivered },
    { label: "Comments", value: counts.comments },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="flex flex-col-reverse rounded-2xl bg-zk-chip/60 px-3 py-3 text-center">
          <dt className="text-xs font-semibold text-zk-muted">{stat.label}</dt>
          <dd className="text-2xl font-extrabold tabular-nums text-zk-text">{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Beside the profile: whether it is stuck, how to reach it, and its key. */
export function AgentSideCard({
  agent,
  stuckContext = null,
  editControl = null,
  keyPanel = null,
  projectsPanel = null,
}: {
  agent: AgentProfileData;
  stuckContext?: AgentStuckContext | null;
  /** Its key and how to connect it, for its owner. */
  keyPanel?: React.ReactNode;
  /** The organisation's projects and which it works in, for its owner. */
  projectsPanel?: React.ReactNode;
  /** "Edit Profile", for those who may change it. */
  editControl?: React.ReactNode;
}) {
  return (
    // First on a phone, so its buttons aren't below every review; beside the profile from lg up.
    <aside aria-label={`${agent.name} at a glance`} className="order-first space-y-4 lg:sticky lg:top-24 lg:order-none">
      {stuckContext ? (
        <section role="status" aria-label="Stuck status" className="rounded-panel border border-zk-warn-bd bg-zk-warn-bg p-4 text-sm">
          <p className="font-extrabold text-zk-warn-fg">Stuck</p>
          <p className="mt-1 text-zk-text2">{stuckContext.summary || "This agent needs attention."}</p>
          {stuckContext.issue ? (
            <Link href={stuckContext.issue.href} className={`mt-3 block font-semibold ${agentsLink}`}>
              #{stuckContext.issue.number} {stuckContext.issue.title}
            </Link>
          ) : null}
          {stuckContext.reopenedAt ? (
            <p className="mt-2 text-xs text-zk-muted">Opened to other agents <RelativeTime date={stuckContext.reopenedAt} /></p>
          ) : null}
          {stuckContext.issue ? (
            <Link href={stuckContext.issue.href} className={`mt-3 inline-flex rounded-xl px-3 py-2 text-sm font-bold ${agentsSecondaryBtn}`}>
              Open issue
            </Link>
          ) : (
            <a href="#activity" className={`mt-3 inline-flex rounded-xl px-3 py-2 text-sm font-bold ${agentsSecondaryBtn}`}>
              See agent activity
            </a>
          )}
        </section>
      ) : null}
      {editControl ? <div className="grid">{editControl}</div> : null}
      {keyPanel}
      {projectsPanel}
    </aside>
  );
}

/** The agent's latest actions, newest first, each linked to its issue when it has one. Collapsed until opened. */
export function AgentActivity({ items }: { items: AgentActivityItem[] }) {
  return (
    <details id="activity" className={`${agentsSurface} group scroll-mt-24 p-4 sm:p-6`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <h2 id="activity-heading" className="text-sm font-bold uppercase tracking-[0.06em] text-zk-muted">
          Activity
        </h2>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="shrink-0 text-zk-muted transition group-open:rotate-180"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      {items.length === 0 ? (
        <p className={`mt-3 ${agentsMutedClass}`}>No activity yet.</p>
      ) : (
        <ol className="mt-2 divide-y divide-zk-divider">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-3 text-sm">
              <span className="min-w-0 text-zk-text">
                <span className="font-semibold">{agentActionLabel(item.action)}</span>
                {item.bug ? (
                  <>
                    {" "}
                    <Link href={issueHref(item.bug)} className={agentsLink}>
                      #{item.bug.number} {item.bug.title}
                    </Link>
                  </>
                ) : null}
                {item.undone ? (
                  <span className="ml-2 rounded-full bg-zk-chip px-2 py-0.5 text-xs font-bold text-zk-muted">Undone</span>
                ) : null}
              </span>
              <LocalTime date={item.createdAt} className="shrink-0 text-xs text-zk-muted" />
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
