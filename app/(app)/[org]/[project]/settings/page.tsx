import { AgentsTab } from "./_parts/agents-tab";
import { parseAgentSort } from "@/lib/agents/agent-sort";

export const metadata = { title: "Settings" };

/** `/<org>/<project>/settings`: one project's Settings, its Agents tab first (#project-settings). */
export default async function ProjectSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string; project: string }>;
  searchParams: Promise<{ sort?: string | string[] }>;
}) {
  const [{ org, project }, { sort }] = await Promise.all([params, searchParams]);
  return <AgentsTab org={org} slug={project} sort={parseAgentSort(sort)} />;
}
