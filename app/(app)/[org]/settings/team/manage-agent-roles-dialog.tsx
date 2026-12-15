"use client";

import type { AgentLevel } from "@prisma/client";
import { useState, useTransition, type FormEvent } from "react";
import { setAgentLevelAction } from "@/app/(app)/settings/agents/actions";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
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
  const toast = useToast();
  const [saved, setSaved] = useState<Partial<Record<string, AgentLevel>>>({});
  const [draft, setDraft] = useState<Partial<Record<string, AgentLevel>>>({});
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [saving, startSaving] = useTransition();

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
      if (appliedCount === changes.length) onClose();
    });
  }

  return (
    // Mounted only while open. It stays open while saving, and a click outside keeps unsaved choices.
    <Modal
      isOpen
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      title="Manage agent roles"
      description={`Choose roles for ${memberName}’s agents. Saved changes apply across ${organisationName}.`}
      size="md"
      isDismissable={false}
    >
      <form onSubmit={save} aria-busy={saving}>
        <div className="py-5">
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
                  invalid={Boolean(errors[id])}
                  value={selected}
                  disabled={saving}
                  onChange={(value) => {
                    if (!isAgentLevel(value)) return;
                    setDraft((previous) => ({ ...previous, [id]: value }));
                    setErrors((previous) => ({ ...previous, [id]: undefined }));
                  }}
                  options={roles.map((role) => ({ value: role, label: AGENT_LEVEL_LABELS[role] }))}
                />
                {errors[id] ? <p role="alert" className="m-0 text-xs text-zk-bad-fg sm:col-span-2">{name}: {errors[id]}</p> : null}
              </li>
            ))}
          </ul>
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-zk-divider pt-4">
          <p role="status" className="m-0 mr-auto text-xs text-zk-muted">
            {changes.length > 0 ? `${changes.length} unsaved ${changes.length === 1 ? "change" : "changes"}` : "No unsaved changes"}
          </p>
          <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || changes.length === 0}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
