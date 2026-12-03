import { AgentsTab } from "./_parts/agents-tab";

export const metadata = { title: "Settings" };

/** `/<org>/<project>/settings`: one project's Settings, its Agents tab first (#project-settings). */
export default async function ProjectSettingsPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project } = await params;
  return <AgentsTab org={org} slug={project} />;
}
