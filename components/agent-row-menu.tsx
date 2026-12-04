"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeAgentAction, type AgentRemovalScope } from "@/app/(app)/[org]/[project]/settings/_parts/agent-removal-actions";
import { IssueActionsMenu } from "@/components/issue-actions-menu";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/** A plain menu item: text, no button chrome. */
const ITEM = "w-full cursor-pointer rounded-control px-3 py-2 text-left text-sm text-zk-text hover:bg-zk-chip";

/**
 * An agent's ⋯ menu on Settings → Agents (#agent-removal): its owner removes it from this project; an organisation
 * admin also from the organisation, or removes its owner and all their agents from the organisation. Each asks to confirm first.
 */
export function AgentRowMenu({
  agentId,
  agentName,
  ownerName,
  projectId,
  projectName,
  organisationId,
  canRemoveFromOrganisation,
  canRemoveOwner,
}: {
  agentId: string;
  agentName: string;
  ownerName: string | null;
  projectId: string;
  projectName: string;
  organisationId: string;
  /** Organisation admins only. */
  canRemoveFromOrganisation: boolean;
  /** Organisation admins, and not for the viewer's own agents: they leave from the organisation's settings. */
  canRemoveOwner: boolean;
}) {
  const [scope, setScope] = useState<AgentRemovalScope | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const owner = ownerName ?? "its owner";

  const question: Record<AgentRemovalScope, string> = {
    project: `Remove ${agentName} from ${projectName}? It can still work in the organisation's other projects. Its open work here goes back to Open.`,
    organisation: `Remove ${agentName} from the organisation? Its keys here stop working and its open work goes back to Open.`,
    owner: `Remove ${owner} and all their agents from the organisation? They lose access, their agents are switched off here, and their open work goes back to Open.`,
  };
  const done: Record<AgentRemovalScope, string> = {
    project: `${agentName} was removed from ${projectName}.`,
    organisation: `${agentName} was removed from the organisation.`,
    owner: `${owner} and their agents were removed from the organisation.`,
  };

  const confirm = () => {
    if (!scope) return;
    setError(null);
    startTransition(async () => {
      const result = await removeAgentAction(scope, { agentId, projectId, organisationId });
      if ("error" in result) return setError(result.error);
      toast(done[scope]);
      setScope(null);
      router.refresh();
    });
  };

  return (
    <IssueActionsMenu plain>
      {scope ? (
        <div className="flex w-72 flex-col gap-2.5 text-sm">
          <p className="m-0 text-zk-text">{question[scope]}</p>
          {error ? (
            <p role="alert" className="m-0 text-xs font-medium text-zk-bad-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={() => { setScope(null); setError(null); }}>
              Back
            </Button>
            <Button type="button" variant="danger" disabled={pending} onClick={confirm}>
              {pending ? "Removing…" : "Remove"}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <button type="button" className={ITEM} onClick={() => setScope("project")}>
            Remove from project
          </button>
          {canRemoveFromOrganisation ? (
            <button type="button" className={ITEM} onClick={() => setScope("organisation")}>
              Remove from organisation
            </button>
          ) : null}
          {canRemoveOwner ? (
            <button type="button" className={ITEM} onClick={() => setScope("owner")}>
              Remove {owner} and their agents
            </button>
          ) : null}
        </>
      )}
    </IssueActionsMenu>
  );
}
