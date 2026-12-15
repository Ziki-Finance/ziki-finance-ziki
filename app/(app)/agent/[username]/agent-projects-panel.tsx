"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { setAgentInProjectAction } from "@/app/(app)/settings/agents/actions";
import { agentsMutedClass } from "@/app/(app)/settings/agents/agents-ui";

export type AgentProjectRow = { id: string; name: string; in: boolean; removed: boolean };
export type AgentOrganisationRow = { id: string; name: string; projects: AgentProjectRow[] };

/**
 * For its owner (#user-agents): Activate Agent in, a choice of the organisations they are in (the one they are in now
 * chosen first), and that organisation's projects, each with a switch showing whether the agent works there. Switching
 * one on brings it in (into the organisation too, if it isn't there yet); switching one off asks first, then removes
 * it from that project and hands its work there back.
 */
export function AgentProjectsPanel({
  agentId,
  agentName,
  organisations,
  currentOrganisationId,
}: {
  agentId: string;
  agentName: string;
  organisations: AgentOrganisationRow[];
  currentOrganisationId: string | null;
}) {
  const selectId = useId();
  const [organisationId, setOrganisationId] = useState(
    organisations.find((row) => row.id === currentOrganisationId)?.id ?? organisations[0]?.id ?? "",
  );
  const projects = organisations.find((row) => row.id === organisationId)?.projects ?? [];
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function toggle(project: AgentProjectRow) {
    const on = !project.in;
    if (!on) {
      const ok = await confirm({
        title: `Take ${agentName} out of ${project.name}?`,
        body: "It stops working in this project and any work it holds here is handed back. It keeps working in the other projects.",
        confirmLabel: "Take it out",
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusy(project.id);
    startTransition(async () => {
      const result = await setAgentInProjectAction(agentId, project.id, on);
      setBusy(null);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(on ? `${agentName} now works in ${project.name}.` : `${agentName} no longer works in ${project.name}.`, "success");
      router.refresh();
    });
  }

  return (
    <section className="space-y-2" aria-labelledby="agent-projects-heading">
      <h2 id="agent-projects-heading" className="px-2.5 text-[11px] font-bold uppercase tracking-wide text-zk-muted">
        <label htmlFor={selectId}>Activate Agent in:</label>
      </h2>
      <div className="px-2.5">
        <select
          id={selectId}
          value={organisationId}
          onChange={(event) => setOrganisationId(event.target.value)}
          className="h-9 w-full rounded-control border border-zk-border bg-zk-surface px-2 text-sm font-medium text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
        >
          {organisations.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </div>
      {projects.length === 0 ? (
        <p className={`px-2.5 ${agentsMutedClass}`}>No projects yet.</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {projects.map((project) => (
            <li key={project.id} className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-sm">
              <span className="min-w-0 truncate font-medium text-zk-text">{project.name}</span>
              <button
                type="button"
                role="switch"
                aria-checked={project.in}
                aria-label={`${agentName} in ${project.name}`}
                title={project.removed && !project.in ? "Removed from this project" : project.in ? "Enabled" : "Not enabled"}
                disabled={busy === project.id}
                onClick={() => void toggle(project)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
                  project.in ? "bg-emerald-500" : "bg-zk-border"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transition ${project.in ? "translate-x-[1.125rem]" : "translate-x-0.5"}`}
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
