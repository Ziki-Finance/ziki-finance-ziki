"use client";

import type { AgentLevel } from "@prisma/client";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { setAgentLevelAction } from "@/app/(app)/settings/agents/actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { AGENT_LEVEL_LABELS, isAgentLevel, settableLevels } from "@/lib/agents/levels";

const roles = settableLevels({ isOwner: false, isAdminOfOrganisation: true });

type Agent = { id: string; name: string; level: AgentLevel };

export function ManageAgentRolesDialog({ agents, memberName, organisationId, organisationName, onClose }: {
  agents: Agent[];
  memberName: string;
  organisationId: string;
  organisationName: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const toast = useToast();
  const [saved, setSaved] = useState<Partial<Record<string, AgentLevel>>>({});
  const [draft, setDraft] = useState<Partial<Record<string, AgentLevel>>>({});
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [saving, startSaving] = useTransition();

  useEffect(() => {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    heading.current?.focus();
  }, []);

  const rows = agents.map((agent) => {
    const current = saved[agent.id] ?? agent.level;
    return { ...agent, current, selected: draft[agent.id] ?? current };
  });
  const changes = rows.filter(({ current, selected }) => selected !== current);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || changes.length === 0) return;

    startSaving(async () => {
      const applied: Record<string, AgentLevel> = {};
      const failed: Record<string, string> = {};
      for (const { id, selected } of changes) {
        try {
          const result = await setAgentLevelAction(id, selected, organisationId);
          if (result.ok) applied[id] = selected;
          else failed[id] = result.error;
        } catch {
          failed[id] = "Couldn’t save this role. Try again.";
        }
      }

      setSaved((previous) => ({ ...previous, ...applied }));
      setErrors(failed);
      const appliedCount = Object.keys(applied).length;
      if (appliedCount > 0) toast(appliedCount === 1 ? "Agent role saved." : `${appliedCount} agent roles saved.`, "success");
      if (appliedCount === changes.length) dialog.current?.close();
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-xl overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
    >
      <form onSubmit={save} aria-busy={saving}>
        <header className="flex flex-col gap-2 px-4 pt-4 sm:px-6 sm:pt-6">
          <h2 ref={heading} tabIndex={-1} id={titleId} className="m-0 text-lg font-bold leading-6 outline-none">
            Manage agent roles
          </h2>
          <p id={descriptionId} className="m-0 break-words text-sm leading-relaxed text-zk-muted">
            Choose roles for {memberName}’s agents. Saved changes apply across {organisationName}.
          </p>
        </header>
        <div className="px-4 py-5 sm:px-6 sm:py-6">
          <ul className="m-0 list-none divide-y divide-zk-divider rounded-panel border border-zk-border p-0">
            {rows.map(({ id, name, current, selected }) => (
              <li key={id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-start sm:gap-x-4">
                <div className="min-w-0 sm:pt-2">
                  <div className="break-words text-sm font-semibold leading-5">{name}</div>
                  {selected !== current ? (
                    <p className="m-0 mt-1 text-xs text-zk-muted">Current role: {AGENT_LEVEL_LABELS[current]}</p>
                  ) : null}
                </div>
                <Select
                  aria-label={`Agent role for ${name}`}
                  aria-invalid={errors[id] ? true : undefined}
                  value={selected}
                  disabled={saving}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!isAgentLevel(value)) return;
                    setDraft((previous) => ({ ...previous, [id]: value }));
                    setErrors((previous) => ({ ...previous, [id]: undefined }));
                  }}
                >
                  {roles.map((role) => <option key={role} value={role}>{AGENT_LEVEL_LABELS[role]}</option>)}
                </Select>
                {errors[id] ? <p role="alert" className="m-0 text-xs text-zk-bad-fg sm:col-span-2">{name}: {errors[id]}</p> : null}
              </li>
            ))}
          </ul>
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-zk-divider px-4 py-4 sm:px-6">
          <p role="status" className="m-0 mr-auto text-xs text-zk-muted">
            {changes.length > 0 ? `${changes.length} unsaved ${changes.length === 1 ? "change" : "changes"}` : "No unsaved changes"}
          </p>
          <Button type="button" variant="secondary" disabled={saving} onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || changes.length === 0}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
