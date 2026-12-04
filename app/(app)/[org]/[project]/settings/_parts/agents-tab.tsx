import { StatCards } from "@/components/stat-cards";
import { readWorkStats } from "@/lib/work-stats";
import { loadProjectAgents } from "@/lib/agents/project-agents";
import { AgentsPanel } from "@/components/agents-panel";
import type { AgentSort } from "@/lib/agents/agent-sort";
import { settingsAccess } from "./settings-project";

/**
 * Settings' Agents tab, its first (#project-settings): the work done (the stat cards, this week against last,
 * #work-stats), the viewer's own agents, then every other agent at work there (#online-agents), each with what it is
 * on and the one thing the viewer can do about it, in the project.
 */
export async function AgentsTab({ org, slug, sort }: { org: string; slug: string; sort: AgentSort }) {
  const { user, organisationId, project, admin } = await settingsAccess(org, slug);
  const projectId = project.id;
  const now = new Date();
  const [stats, agents] = await Promise.all([
    readWorkStats({ organisationId, projectId }),
    loadProjectAgents({ projectId, organisationId, viewerId: user.id, now }),
  ]);
  const mine = agents.filter((agent) => agent.ownerUserId === user.id);
  const others = agents.filter((agent) => agent.ownerUserId !== user.id);
  // #agent-removal: each of the viewer's own agents gets a ⋯ menu to remove it from the project; organisation admins
  // get one on every row.
  const manage = { projectId, projectName: project.name, organisationId, admin };

  return (
    <div className="flex flex-col gap-4">
      <StatCards stats={stats} />
      <AgentsPanel
        id="your-agents-heading"
        title="Your agents"
        empty="None of your agents is at work here. Connect one from your agents page."
        agents={mine}
        viewerId={user.id}
        now={now}
        sort={sort}
        manage={manage}
      />
      <AgentsPanel
        id="other-agents-heading"
        title="Other agents"
        empty="No other agents are at work here."
        agents={others}
        viewerId={user.id}
        now={now}
        sort={sort}
        showSort
        manage={manage}
      />
    </div>
  );
}
