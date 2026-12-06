"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { WorkflowGateFields } from "@/components/workflow-gate-fields";
import type { StoredWorkflowGates, WorkflowGateValues } from "@/lib/workflow-config";
import { updateOrganisationWorkflowAction, type OrganisationWorkflowResult } from "./actions";

/** The organisation's idea vote threshold and issue confirmations (#workflow-gates), which its projects follow unless they set their own. */
export function OrganisationWorkflowForm({
  organisationId,
  stored,
  builtIn,
}: {
  organisationId: string;
  stored: StoredWorkflowGates;
  /** What each gate is when the organisation sets none. */
  builtIn: WorkflowGateValues;
}) {
  const [result, action, pending] = useActionState<OrganisationWorkflowResult | undefined, FormData>(
    updateOrganisationWorkflowAction,
    undefined,
  );
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="organisationId" value={organisationId} />
      {result && !result.ok ? (
        <p role="alert" className="rounded-xl bg-zk-bad-bg p-3 text-sm text-zk-bad-fg">
          {result.error}
        </p>
      ) : null}
      <WorkflowGateFields
        idPrefix="organisation-workflow"
        stored={stored}
        inherited={builtIn}
        inheritLabel="Default"
        errors={result && !result.ok ? result.fieldErrors : undefined}
      />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save workflow"}
        </Button>
        {result?.ok ? <span role="status" className="text-sm text-zk-ok-fg">Workflow saved.</span> : null}
      </div>
    </form>
  );
}
