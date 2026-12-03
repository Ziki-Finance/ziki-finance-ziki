import { StatCards } from "@/components/stat-cards";
import { readWorkStats } from "@/lib/work-stats";
import { loadProjectAgents } from "@/lib/agents/project-agents";
import { AgentsPanel } from "@/components/agents-panel";
import { settingsAccess } from "./settings-project";

/**
 * Settings' Agents tab, its first (#project-settings): the work done (the stat cards, this week against last,
 * #work-stats), the viewer's own agents, then every other agent at work there (#online-agents), each with what it is
 * on and the one thing the viewer can do about it, in the project.
 */
export async function AgentsTab({ org, slug }: { org: string; slug: string }) {
  const { user, organisationId, project } = await settingsAccess(org, slug);
  const projectId = project.id;
  const place = project.name;
  const now = new Date();
  const [stats, agents] = await Promise.all([
    readWorkStats({ organisationId, projectId }),
    loadProjectAgents({ projectId, organisationId, now }),
  ]);
  const mine = agents.filter((agent) => agent.ownerUserId === user.id);
  const others = agents.filter((agent) => agent.ownerUserId !== user.id);

  return (
    <div className="flex flex-col gap-4">
      <StatCards stats={stats} />
      <AgentsPanel
        id="your-agents-heading"
        title="Your agents"
        description={`Your agents at work in ${place}, online first`}
        empty="None of your agents is at work here. Connect one from your agents page."
        agents={mine}
        viewerId={user.id}
        now={now}
      />
      <AgentsPanel
        id="other-agents-heading"
        title="Other agents"
        description={`Everyone else's agents at work in ${place}, online first`}
        empty="No other agents are at work here."
        agents={others}
        viewerId={user.id}
        now={now}
      />
    </div>
  );
}
