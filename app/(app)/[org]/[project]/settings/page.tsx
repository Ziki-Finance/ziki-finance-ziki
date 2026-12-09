import { redirect } from "next/navigation";
import { projectRef, settingsPath } from "@/lib/project-paths";

export const metadata = { title: "Settings" };

/**
 * `/<org>/<project>/settings`: one project's Settings (#project-settings). It has no Agents tab (agents are managed at
 * /agents/mine), so it opens on Project notes, the tab every member sees.
 */
export default async function ProjectSettingsPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project } = await params;
  redirect(settingsPath(projectRef(org, project), "notes"));
}
