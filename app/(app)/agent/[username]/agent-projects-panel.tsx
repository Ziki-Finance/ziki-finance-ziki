"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { setAgentInProjectAction } from "@/app/(app)/settings/agents/actions";
import { agentsMutedClass } from "@/app/(app)/settings/agents/agents-ui";

export type AgentProjectRow = { id: string; name: string; in: boolean; removed: boolean };

/**
 * For its owner (#user-agents): every project in the organisation you are in, each with a switch showing whether
 * the agent works there. Switching one on brings it in (into the organisation too, if it isn't there yet); switching
 * one off asks first, then removes it from that project and hands its work there back.
 */
export function AgentProjectsPanel({
  agentId,
  agentName,
  organisation,
  projects,
}: {
  agentId: string;
  agentName: string;
  organisation: { id: string; name: string };
  projects: AgentProjectRow[];
}) {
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
        Projects in {organisation.name}
      </h2>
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
