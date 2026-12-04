import type { Metadata } from "next";
import { organisationWorkflowGates } from "@/lib/workflow";
import { WORKFLOW_GATES, WORKFLOW_GATE_LABELS, builtInWorkflowGates } from "@/lib/workflow-config";
import { loadOrg } from "../org-context";
import { OrgPageHeader, ReadOnlyNote, orgCard } from "../org-ui";
import { OrganisationWorkflowForm } from "./workflow-form";

export const metadata: Metadata = { title: "Workflow" };

/**
 * The organisation's workflow gates (#workflow-gates): the idea vote threshold, the approvals every idea needs, the
 * confirmations a new issue needs and the approvals a flagged change needs, with the human approval guidelines. Its
 * projects follow them unless a project sets its own. Owners and admins change them; members read them.
 */
export default async function OrgWorkflowPage() {
  const { org } = await loadOrg();
  if (!org) return null;
  const { stored, inherited, humanMembers, guidelines } = await organisationWorkflowGates(org.id);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <OrgPageHeader title="Workflow">
        What ideas and new issues wait for in {org.name}&apos;s projects. A project follows these unless its own workflow
        settings change them.
      </OrgPageHeader>

      {org.admin ? (
        <section className={orgCard}>
          <OrganisationWorkflowForm
            organisationId={org.id}
            stored={stored}
            builtIn={builtInWorkflowGates(humanMembers)}
            humanMembers={humanMembers}
            guidelines={guidelines}
          />
        </section>
      ) : (
        <>
          <ReadOnlyNote>Only owners and admins can change the workflow settings.</ReadOnlyNote>
          <section className={orgCard}>
            <dl className="grid gap-3 sm:grid-cols-2">
              {WORKFLOW_GATES.map((gate) => (
                <div key={gate}>
                  <dt className="text-xs font-semibold text-zk-muted">{WORKFLOW_GATE_LABELS[gate]}</dt>
                  <dd className="text-sm text-zk-text">{inherited[gate] === 0 ? "Off" : inherited[gate]}</dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      )}
    </div>
  );
}
