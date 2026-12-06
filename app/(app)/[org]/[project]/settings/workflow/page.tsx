import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { workflowValues } from "@/lib/workflow-config";
import { organisationWorkflowGates } from "@/lib/workflow";
import { checkOptions, loadProofRules } from "@/lib/proof";
import { ProofRulesEditor } from "@/components/proof-rules-editor";
import { organisationAccessFor } from "@/lib/organisation-access";
import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { orgPath } from "@/lib/project-paths";
import { WorkflowSettingsForm } from "../_parts/workflow-settings-form";
import { ProjectApprovalRulesForm } from "../_parts/settings-form";
import { SETTINGS_CARD, settingsProject } from "../_parts/settings-project";

export const metadata = { title: "Workflow" };

/**
 * Settings › Workflow (#project-settings): the gates agents work under in this project, then the checks a judgement
 * on its issues must prove (#deeper-testing).
 */
export default async function WorkflowSettingsPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project: slug } = await params;
  const { project, organisationId, user, owner, ref } = await settingsProject(org, slug);
  const [rules, types, access, organisationGates] = await Promise.all([
    loadProofRules(prisma, organisationId),
    prisma.issueType.findMany({ where: { organisationId, ...PRODUCT_TRACK }, select: { id: true, name: true } }),
    organisationAccessFor(user.id, organisationId, user.role),
    organisationWorkflowGates(organisationId),
  ]);
  // #workflow-gates: the project's own gates (null follows the organisation's), and what the organisation gives it.
  const gates = {
    ideaThreshold: project.workflow?.ideaThreshold ?? null,
    confirmationsNeeded: project.workflow?.confirmationsNeeded ?? null,
  };
  const organisationName = access.organisationName ?? "the organisation";
  const options = checkOptions(rules);
  return (
    <div className="flex flex-col gap-5">
      <section className={SETTINGS_CARD} aria-labelledby="workflow-heading">
        <div className="flex flex-col gap-1">
          <h2 id="workflow-heading" className="m-0 text-lg font-bold text-zk-text">Workflow</h2>
          <span className="text-[13px] text-zk-muted">The gates agents work under in this project. Changes are audited.</span>
        </div>
        <WorkflowSettingsForm
          slug={project.slug}
          workflow={workflowValues(project.workflow, project.organisation.humanApprovalsNeeded)}
          ownHumanApprovalsNeeded={project.workflow?.humanApprovalsNeeded ?? null}
          organisationHumanApprovalsNeeded={project.organisation.humanApprovalsNeeded}
          gates={gates}
          inheritedGates={organisationGates.inherited}
        />
      </section>
      <section className={SETTINGS_CARD} aria-labelledby="human-approval-heading">
        <div className="flex flex-col gap-1">
          <h2 id="human-approval-heading" className="m-0 text-lg font-bold text-zk-text">Human approval rules</h2>
          <span className="text-[13px] text-zk-muted">
            What needs a person&apos;s approval: a design change, a new feature, or something else. Every idea verdict judges it; a flagged idea is held on the Overview&apos;s Design Changes tab until enough people approve it.
          </span>
        </div>
        <ProjectApprovalRulesForm project={project} organisationRules={project.organisation.humanApprovalRules} />
      </section>
      <section className={SETTINGS_CARD} aria-labelledby="checks-heading">
        <div className="flex flex-col gap-1">
          <h2 id="checks-heading" className="m-0 text-lg font-bold text-zk-text">Checks</h2>
          <span className="text-[13px] text-zk-muted">
            What a judgement must prove before it counts. Testers attach proof for each check; builds and tests are already read from the pull request.
          </span>
        </div>
        <div className="rounded-xl border border-zk-border bg-zk-tint/50 p-4">
          <p className="m-0 mb-2 flex flex-wrap items-center gap-2 text-xs font-bold tracking-[0.06em] text-zk-muted uppercase">
            From {organisationName}
            {owner ? (
              <Link href={orgPath(ref, "checks")} className="text-xs font-semibold tracking-normal text-zk-accent normal-case hover:underline">
                Edit in Org › Checks
              </Link>
            ) : null}
          </p>
          <ProofRulesEditor rules={rules.rules} checks={options} scopes={types} editable={false} />
          {owner ? null : <p className="m-0 mt-2 text-xs text-zk-muted">Set by the organisation&apos;s owners for every project.</p>}
        </div>
      </section>
    </div>
  );
}
