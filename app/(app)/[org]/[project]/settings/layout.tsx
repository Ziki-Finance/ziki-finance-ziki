import "@/app/(app)/settings/settings-design.css";
import { SettingsHeader } from "./_parts/settings-header";

/** A project's Settings (#project-settings): its top and big tabs, then the tab open. */
export default async function ProjectSettingsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string; project: string }> }) {
  const { org, project } = await params;
  return (
    <div className="settings-page settings-design mx-auto flex w-full max-w-5xl flex-col gap-5 pb-10">
      <SettingsHeader org={org} slug={project} />
      {children}
    </div>
  );
}
