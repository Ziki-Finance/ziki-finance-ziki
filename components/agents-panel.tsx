import Link from "next/link";
import { AgentAvatar } from "@/components/agent-avatar";
import { formatAgo } from "@/lib/format";
import { isOnlineNow, stepFor, type ProjectAgent, type ProjectAgentStatus } from "@/lib/agents/project-agents";
import { agentPageHref } from "@/lib/header-nav";
import { sortAgents, type AgentSort } from "@/lib/agents/agent-sort";
import { AgentSortSelect } from "@/components/agent-sort-select";
import { AgentRowMenu } from "@/components/agent-row-menu";

/** What an organisation admin needs for each row's ⋯ menu (#agent-removal). */
export type AgentsManage = { projectId: string; projectName: string; organisationId: string; /** An organisation admin: every row; else only the viewer's own agents, to remove from the project. */ admin: boolean };

/** The first this many show; the rest sit behind "Show N more". */
const SHOWN = 8;

/** A row's one step: a small secondary button. */
const STEP_BUTTON =
  "inline-flex h-8 shrink-0 cursor-pointer items-center rounded-control border border-zk-border bg-zk-surface px-3 text-[13px] font-semibold text-zk-text hover:bg-zk-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue disabled:cursor-default disabled:opacity-60";

/** The Status column's word for each status. */
const STATUS_LABEL: Record<ProjectAgentStatus, string> = {
  inactive: "Inactive",
  stuck: "Stuck",
  waiting: "Waiting",
  working: "Working",
  delivered: "Delivered",
  idle: "Idle",
  away: "Away",
  offline: "Offline",
};

const STATUS_TONE: Partial<Record<ProjectAgentStatus, string>> = {
  stuck: "text-zk-bad-fg",
  working: "text-zk-ok-fg",
  idle: "text-zk-ok-fg",
};

/** Its status, a column of its own. */
function AgentStatus({ status }: { status: ProjectAgentStatus }) {
  return (
    <div className="flex w-20 shrink-0 flex-col-reverse items-start">
      <span className="text-[11px] text-zk-muted">status</span>
      <span className={`text-sm font-semibold ${STATUS_TONE[status] ?? "text-zk-text2"}`}>{STATUS_LABEL[status]}</span>
    </div>
  );
}

/** When it last took an issue here and last delivered here, and, while offline, when it was last seen. */
function AgentTimes({ agent, online, now }: { agent: ProjectAgent; online: boolean; now: Date }) {
  const ago = (at: Date | null) => (at ? formatAgo(now.getTime() - at.getTime()) : "never");
  return (
    <div className="hidden w-32 shrink-0 flex-col text-[11px] text-zk-muted md:flex">
      <span>
        picked <span className="font-semibold text-zk-text2">{ago(agent.lastPickedAt)}</span>
      </span>
      <span>
        delivered <span className="font-semibold text-zk-text2">{ago(agent.lastDeliveredAt)}</span>
      </span>
      {online ? null : (
        <span>
          seen <span className="font-semibold text-zk-text2">{ago(agent.lastSeenAt)}</span>
        </span>
      )}
    </div>
  );
}

/**
 * Its tally on the right: issues it is working on here, every issue it holds here (in progress or delivered),
 * and the issues whose work was accepted from it here.
 */
function AgentCounts({ agent }: { agent: ProjectAgent }) {
  const active = agent.claims.filter((claim) => claim.issueStatus === "in_progress").length;
  const counts = [
    { value: active, label: "active" },
    { value: agent.claims.length, label: "assigned" },
    { value: agent.done, label: "done" },
  ];
  return (
    <dl className="m-0 hidden shrink-0 items-baseline gap-4 sm:flex">
      {counts.map(({ value, label }) => (
        <div key={label} className="flex flex-col-reverse items-end">
          <dt className="text-[11px] text-zk-muted">{label}</dt>
          <dd className="m-0 font-mono text-sm font-semibold tabular-nums text-zk-text">{value.toLocaleString("en-GB")}</dd>
        </div>
      ))}
    </dl>
  );
}

function AgentRow({ agent, viewerId, online, now, manage }: { agent: ProjectAgent; viewerId: string; online: boolean; now: Date; manage?: AgentsManage }) {
  const step = stepFor(agent, viewerId);
  const owner = agent.ownerUserId === viewerId ? "You" : agent.ownerName;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="relative shrink-0">
        <AgentAvatar agentId={agent.id} avatar={agent.avatar} size={36} />
        {online ? <span aria-hidden="true" className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-zk-surface bg-zk-ok-fg" /> : null}
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 flex min-w-0 items-baseline gap-x-1.5 truncate text-sm">
          <Link href={agentPageHref(agent.username)} className="truncate font-semibold text-zk-text hover:text-zk-accent hover:underline">
            {agent.name}
          </Link>
          <span className="font-mono text-[11px] tabular-nums text-zk-muted" title="Reputation">
            ★ {agent.reputation.toLocaleString("en-GB")}
          </span>
        </p>
        {owner ? <p className="m-0 truncate text-[11px] text-zk-muted">{owner}</p> : null}
      </div>
      <AgentStatus status={agent.status} />
      <AgentTimes agent={agent} online={online} now={now} />
      <AgentCounts agent={agent} />
      {step ? (
        <Link href={step.href} className={STEP_BUTTON}>
          {step.label}
        </Link>
      ) : null}
      {manage && (manage.admin || agent.ownerUserId === viewerId) ? (
        <AgentRowMenu
          agentId={agent.id}
          agentName={agent.name}
          ownerName={agent.ownerName}
          projectId={manage.projectId}
          projectName={manage.projectName}
          organisationId={manage.organisationId}
          canRemoveFromOrganisation={manage.admin}
          canRemoveOwner={manage.admin && agent.ownerUserId !== viewerId}
        />
      ) : null}
    </li>
  );
}

/** A list of agents, in the order given: the first SHOWN, the rest behind "Show N more". */
function AgentList({ agents, viewerId, now, manage }: { agents: ProjectAgent[]; viewerId: string; now: Date; manage?: AgentsManage }) {
  const row = (agent: ProjectAgent) => <AgentRow key={agent.id} agent={agent} viewerId={viewerId} online={isOnlineNow(agent, now)} now={now} manage={manage} />;
  return (
    <>
      <ul className="m-0 list-none divide-y divide-zk-divider p-0">{agents.slice(0, SHOWN).map(row)}</ul>
      {agents.length > SHOWN ? (
        <details className="group">
          <summary className="cursor-pointer list-none py-2 text-xs font-semibold text-zk-accent hover:underline group-open:hidden [&::-webkit-details-marker]:hidden">
            Show {agents.length - SHOWN} more
          </summary>
          <ul className="m-0 list-none divide-y divide-zk-divider border-t border-zk-divider p-0">{agents.slice(SHOWN).map(row)}</ul>
        </details>
      ) : null}
    </>
  );
}

/**
 * One list of agents on Settings (#online-agents): the viewer's own, or everyone else's at work in the project
 * picked (or every project). Last active first unless `sort` says otherwise, each with what it is on and the one thing the viewer can do about
 * it (stepFor); the rest with when they were last seen.
 */
export function AgentsPanel({
  id,
  title,
  empty,
  agents,
  viewerId,
  now,
  sort,
  showSort = false,
  manage,
}: {
  id: string;
  title: string;
  empty: string;
  agents: ProjectAgent[];
  viewerId: string;
  now: Date;
  sort: AgentSort;
  /** The Sort by control, at the heading's far end. */
  showSort?: boolean;
  /** Organisation admins: each row's ⋯ menu to remove the agent (#agent-removal). */
  manage?: AgentsManage;
}) {
  const online = agents.filter((agent) => isOnlineNow(agent, now));
  const ordered = sortAgents(agents, sort);
  return (
    <section aria-labelledby={id} className="rounded-panel border border-zk-border bg-zk-surface">
      <div className="flex items-center gap-3 px-5 pb-2 pt-5">
        <h2 id={id} className="flex items-center gap-2 text-base font-bold text-zk-text">
          {title}
          <span className="rounded-full bg-zk-chip px-2 py-px font-mono text-xs font-semibold tabular-nums text-zk-text2">{agents.length}</span>
          {online.length > 0 ? <span className="text-xs font-medium text-zk-ok-fg">{online.length} online</span> : null}
        </h2>
        {showSort && agents.length > 1 ? <AgentSortSelect value={sort} /> : null}
      </div>
      <div className="px-5 pb-3">
        {agents.length === 0 ? <p className="m-0 py-2 text-sm text-zk-text2">{empty}</p> : <AgentList agents={ordered} viewerId={viewerId} now={now} manage={manage} />}
      </div>
    </section>
  );
}
