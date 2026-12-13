import Link from "next/link";
import { AgentAvatar } from "@/components/agent-avatar";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { currentOrganisationIdFor } from "@/lib/organisation-context";
import { loadOwnAgents, type DashboardAgent } from "@/lib/dashboard-overview";
import { agentLately } from "@/lib/agent-activity";
import { activeIdleLabel, activityGroup, compareInAllAgents, isActive, type AgentActivity } from "@/lib/agents-dock";
import { Office3D, type OfficeAgent } from "@/components/3doffice";
import { isAdminOfOrganisation } from "@/lib/agents/membership";
import { AgentSelection, SelectAgent, SelectAllAgents } from "./agent-selection";
import { BackButton } from "./back-button";
import { agentPageHref } from "@/lib/header-nav";
import { agentsLink, agentsMutedClass, agentsSurface } from "@/app/(app)/settings/agents/agents-ui";

export const metadata = { title: "All agents" };

const STATUS_LABEL: Record<DashboardAgent["status"], string> = {
  working: "Working",
  waiting: "Waiting on its owner",
  stuck: "Stuck",
  idle: "Idle",
  offline: "Offline",
};

const STATUS_TONE: Record<DashboardAgent["status"] | "active", string> = {
  active: "bg-emerald-50 text-emerald-700",
  working: "bg-zk-ok-bg text-zk-ok-fg",
  waiting: "bg-zk-bad-bg text-zk-bad-fg",
  stuck: "bg-zk-warn-bg text-zk-warn-fg",
  idle: "bg-zk-info-bg text-zk-info-fg",
  offline: "bg-zk-chip text-zk-muted",
};

/** "5 mins ago", "3 hours ago", "2 days ago": when it was last seen. */
function seen(at: Date | null, now: Date): string {
  if (!at) return "Never";
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** When it was last seen: its key, events and held claims, or a pickup or delivery in the last 12 hours, the latest. */
function lastSeen(at: Date | null, recentAt: number | null): Date | null {
  if (recentAt === null) return at;
  return !at || recentAt > at.getTime() ? new Date(recentAt) : at;
}

/** The ticket it works on now, one it is stuck on too; null when it has none. */
const heldIssue = (agent: DashboardAgent) => (agent.status === "working" || agent.status === "stuck" ? agent.issue : null);

/**
 * All agents (#1723): every agent in the organisation you are in, your own and everyone else's, offline ones too, so
 * nothing the agents bar leaves out is lost. Whoever picked up or delivered something in the last 12 hours comes first
 * (#1725), then everyone else by what they delivered in all (#1740). Choose some to remove them together.
 */
export default async function AllAgentsPage() {
  const user = await requireUser();
  const organisationId = await currentOrganisationIdFor(user.id);
  const now = new Date();
  const heading = (
    <div className="flex items-center gap-3">
      <BackButton />
      <h1 className="text-3xl font-extrabold tracking-tight text-zk-text">All agents</h1>
    </div>
  );
  if (!organisationId) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-6">
        {heading}
        <p className={agentsMutedClass}>Join or open an organisation to see its agents.</p>
      </div>
    );
  }

  const [mine, others] = await Promise.all([
    loadOwnAgents({ userId: user.id, organisationId, now }),
    loadOwnAgents({ userId: user.id, organisationId, now, others: true }),
  ]);
  const everyone = [...mine.map((agent) => ({ agent, yours: true })), ...others.map((agent) => ({ agent, yours: false }))];
  const ids = everyone.map(({ agent }) => agent.id);
  const [lately, owners, everDelivered, isAdmin, organisation] = await Promise.all([
    agentLately(organisationId, ids, now),
    prisma.agent.findMany({ where: { id: { in: ids } }, select: { id: true, owner: { select: { name: true, email: true } } } }),
    // Every ticket each ever delivered here, each once.
    ids.length
      ? prisma.delivery.groupBy({ by: ["agentId"], where: { agentId: { in: ids }, bug: { organisationId } }, _count: { bugId: true } })
      : Promise.resolve([]),
    isAdminOfOrganisation(user, organisationId),
    prisma.organisation.findUniqueOrThrow({
      where: { id: organisationId },
      select: { id: true, name: true, projects: { where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } } },
    }),
  ]);
  const deliveredInAll = new Map(everDelivered.map((row) => [row.agentId, row._count.bugId]));
  const ownerOf = new Map(owners.map((row) => [row.id, row.owner.name ?? row.owner.email.split("@")[0]]));
  const activityOf = (id: string): AgentActivity | undefined => lately.get(id);
  const orderOf = ({ agent }: (typeof everyone)[number]) => ({ id: agent.id, name: agent.name, activity: activityOf(agent.id), deliveredInAll: deliveredInAll.get(agent.id) ?? 0 });
  const rows = everyone.sort((a, b) => compareInAllAgents(orderOf(a), orderOf(b)));
  // Your own agents, or anyone's when you are an admin: the single removals' rule (lib/agents/agent-removal.ts).
  const selectable = rows.filter(({ yours }) => isAdmin || yours).map(({ agent }) => agent.id);
  const canSelect = selectable.length > 0 && (isAdmin || organisation.projects.length > 0);

  // The office over the list (#1723): each agent in its cubicle, in the list's order. Only those that hold work now or
  // have delivered here (#1742): the rest are in the list alone.
  const inOffice = rows.filter(({ agent }) => heldIssue(agent) || (activityOf(agent.id)?.inProgress ?? 0) > 0 || (deliveredInAll.get(agent.id) ?? 0) > 0);
  const office: OfficeAgent[] = inOffice.map(({ agent }) => {
    const activity = activityOf(agent.id);
    const deliveredLastWeek = activity?.deliveredLastWeek ?? 0;
    const label = activeIdleLabel({ status: agent.status, doneLastWeek: deliveredLastWeek, recentAt: activity?.recentAt ?? null, weekScore: activity?.weekScore ?? 0 });
    return {
      id: agent.id, name: agent.name, username: agent.username, avatar: agent.avatar, status: agent.status,
      group: activityGroup(activity), deliveredLastWeek, inProgress: activity?.inProgress ?? 0,
      label: label ?? STATUS_LABEL[agent.status],
    };
  });

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      {heading}
      <Office3D agents={office} />
      {rows.length === 0 ? (
        <p className={agentsMutedClass}>No agents work in this organisation yet.</p>
      ) : (
        <AgentSelection selectable={selectable} isAdmin={isAdmin} organisation={{ id: organisation.id, name: organisation.name }} projects={organisation.projects}>
        <div className={`${agentsSurface} overflow-x-auto`}>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zk-border text-xs font-bold uppercase tracking-wide text-zk-muted">
              <tr>
                {canSelect ? <th className="w-0 py-3 pl-4"><SelectAllAgents /></th> : null}
                <th className="px-4 py-3">Agent</th>
                <th className="px-4 py-3">Whose</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Holds now</th>
                <th className="px-4 py-3">Last 7 days</th>
                <th className="px-4 py-3">Delivered in all</th>
                <th className="px-4 py-3">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ agent, yours }) => {
                const activity = activityOf(agent.id);
                const done = activity?.deliveredLastWeek ?? 0;
                const label = activeIdleLabel({ status: agent.status, doneLastWeek: done, recentAt: activity?.recentAt ?? null, weekScore: activity?.weekScore ?? 0 });
                const tone = agent.status === "idle" && isActive(activity) ? "active" : agent.status;
                const holding = activity?.inProgress ?? 0;
                const held = heldIssue(agent);
                return (
                  <tr key={agent.id} className="border-b border-zk-divider last:border-0">
                    {canSelect ? <td className="py-3 pl-4"><SelectAgent id={agent.id} name={agent.name} /></td> : null}
                    <td className="px-4 py-3">
                      <Link href={agentPageHref(agent.username)} className="flex items-center gap-3">
                        <AgentAvatar agentId={agent.id} avatar={agent.avatar} size={32} className="shrink-0 rounded-full bg-zk-chip" />
                        <span className={agentsLink}>{agent.name}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-zk-text2">{yours ? "You" : ownerOf.get(agent.id) ?? "Someone"}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex whitespace-nowrap rounded-md px-1.5 py-px text-xs font-semibold ${STATUS_TONE[tone]}`}>
                        {label ?? STATUS_LABEL[agent.status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zk-text2">
                      {/* The ticket it works on (one delivered and waiting on review counts too), and how many more it has in progress. */}
                      {held ? <Link href={held.href} className={agentsLink}>#{held.number}</Link> : null}
                      {held && holding > 1 ? <span>{` and ${holding - 1} more`}</span> : null}
                      {!held && holding > 0 ? <span>{`${holding} in progress`}</span> : null}
                      {!held && holding === 0 ? <span className="text-zk-muted">Nothing</span> : null}
                    </td>
                    {/* Only what it has (#1725): no "0 delivered" beside work in progress. */}
                    <td className="px-4 py-3 text-zk-text2">
                      {[done ? `${done} delivered` : null, holding ? `${holding} in progress` : null].filter(Boolean).join(", ") || <span className="text-zk-muted">Nothing</span>}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-zk-text2">{deliveredInAll.get(agent.id) ?? 0}</td>
                    <td className="px-4 py-3 text-zk-muted">{seen(lastSeen(agent.lastSeenAt, activity?.recentAt ?? null), now)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </AgentSelection>
      )}
    </div>
  );
}
