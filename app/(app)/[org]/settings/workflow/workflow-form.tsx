"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { WorkflowGateFields } from "@/components/workflow-gate-fields";
import { DEFAULT_HUMAN_APPROVAL_GUIDELINES } from "@/lib/human-approval-defaults";
import type { StoredWorkflowGates, WorkflowGateValues } from "@/lib/workflow-config";
import { updateOrganisationWorkflowAction, type OrganisationWorkflowResult } from "./actions";

/** The organisation's workflow gates and guidelines (#workflow-gates), which its projects follow unless they set their own. */
export function OrganisationWorkflowForm({
  organisationId,
  stored,
  builtIn,
  humanMembers,
  guidelines,
}: {
  organisationId: string;
  stored: StoredWorkflowGates;
  /** The built-in default for this organisation, for its size. */
  builtIn: WorkflowGateValues;
  humanMembers: number;
  guidelines: string | null;
}) {
  const [result, action, pending] = useActionState<OrganisationWorkflowResult | undefined, FormData>(
    updateOrganisationWorkflowAction,
    undefined,
  );
  const sizeHint =
    humanMembers > 1
      ? "By default one, because the organisation has more than one member."
      : "By default off, because the organisation has one member and nobody else could approve.";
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
        inheritHints={{ ideaApprovalsNeeded: sizeHint, humanApprovalsNeeded: sizeHint }}
        errors={result && !result.ok ? result.fieldErrors : undefined}
      />
      <label htmlFor="organisation-human-approval-guidelines" className="block space-y-1 text-sm font-medium text-zk-text">
        Human approval guidelines
        <Textarea
          id="organisation-human-approval-guidelines"
          name="humanApprovalGuidelines"
          defaultValue={guidelines ?? ""}
          placeholder={DEFAULT_HUMAN_APPROVAL_GUIDELINES}
          maxLength={8000}
          rows={7}
          aria-describedby="organisation-human-approval-hint"
        />
        <span id="organisation-human-approval-hint" className="block text-xs font-normal text-zk-muted">
          What agents flag for human approval, in projects that don&apos;t write their own. Leave it empty for Ziki&apos;s
          default, shown in grey. Maximum 8,000 characters.
        </span>
        {result && !result.ok && result.fieldErrors?.humanApprovalGuidelines ? (
          <span className="block text-xs text-zk-bad-fg">{result.fieldErrors.humanApprovalGuidelines}</span>
        ) : null}
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save workflow"}
        </Button>
        {result?.ok ? <span role="status" className="text-sm text-zk-ok-fg">Workflow saved.</span> : null}
      </div>
    </form>
  );
}
