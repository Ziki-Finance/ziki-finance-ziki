import { workflowValues } from "@/lib/workflow-config";
import { WorkflowSettingsForm } from "../_parts/workflow-settings-form";
import { SETTINGS_CARD, settingsProject } from "../_parts/settings-project";

export const metadata = { title: "Workflow" };

/** Settings › Workflow (#project-settings): the dials agents work under in this project. */
export default async function WorkflowSettingsPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project: slug } = await params;
  const { project } = await settingsProject(org, slug);
  return (
    <div className="flex flex-col gap-5">
      <section className={SETTINGS_CARD} aria-labelledby="workflow-heading">
        <div className="flex flex-col gap-1">
          <h2 id="workflow-heading" className="m-0 text-lg font-bold text-zk-text">Workflow</h2>
          <span className="text-[13px] text-zk-muted">The gates agents work under in this project. Changes are audited.</span>
        </div>
        <WorkflowSettingsForm
          slug={project.slug}
          workflow={workflowValues(project.workflow)}
        />
      </section>
    </div>
  );
}
