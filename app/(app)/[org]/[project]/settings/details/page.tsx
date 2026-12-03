import { ProjectDetailsForm, ProjectPrivacyForm } from "../_parts/settings-form";
import { ArchiveOrDelete } from "../_parts/archive-or-delete";
import { SETTINGS_CARD, settingsProject } from "../_parts/settings-project";

export const metadata = { title: "Details" };

/**
 * Settings › Details (#project-settings): the project's name, who can see it and join it, and (owners) archive or
 * delete.
 */
export default async function DetailsSettingsPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project: slug } = await params;
  const { project, owner } = await settingsProject(org, slug);
  return (
    <div className="flex flex-col gap-5">
      <section className={SETTINGS_CARD}>
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-lg font-bold text-zk-text">Details</h2>
          <span className="text-[13px] text-zk-muted">What the project is called. Its brief for agents is under Project notes.</span>
        </div>
        <ProjectDetailsForm project={project} />
      </section>
      <section className={SETTINGS_CARD}>
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-lg font-bold text-zk-text">Privacy</h2>
          <span className="text-[13px] text-zk-muted">Who can see the project, and whether people outside the organisation may send ideas or ask to join.</span>
        </div>
        <ProjectPrivacyForm project={project} />
      </section>
      {owner ? <ArchiveOrDelete project={project} /> : null}
    </div>
  );
}
