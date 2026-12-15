"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { agentsPrimaryBtn, agentsSecondaryBtn } from "@/app/(app)/settings/agents/agents-ui";
import { renameAgentAction } from "@/app/(app)/agent/[username]/actions";

/**
 * The agent's name on its page, for its owner, with a pencil beside it (#agent-profile): the pencil turns the name
 * into a field with Save and Cancel; Enter saves and Escape puts the name back.
 */
export function AgentNameEdit({ agentId, name }: { agentId: string; name: string }) {
  const router = useRouter();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const editing = draft !== null;

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  function save() {
    if (draft === null) return;
    const next = draft.trim();
    if (!next || next === name) {
      setDraft(null);
      return;
    }
    startSave(async () => {
      const result = await renameAgentAction(agentId, next);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(`Renamed to ${result.name}.`, "success");
      setDraft(null);
      router.refresh();
    });
  }

  return editing ? (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
      <input
        ref={inputRef}
        aria-label="Agent name"
        value={draft ?? ""}
        maxLength={80}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setDraft(null);
          }
        }}
        className="min-w-0 rounded-control border border-zk-border bg-zk-surface px-2 py-0.5 text-2xl font-extrabold tracking-tight text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
      />
      <button type="button" onClick={save} disabled={saving} className={agentsPrimaryBtn}>
        {saving ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={() => setDraft(null)} disabled={saving} className={agentsSecondaryBtn}>
        Cancel
      </button>
    </span>
  ) : (
    <span className="inline-flex items-center gap-2">
      <h1 className="break-words text-2xl font-extrabold tracking-tight text-zk-text">{name}</h1>
      <button
        type="button"
        onClick={() => setDraft(name)}
        aria-label={`Rename ${name}`}
        title="Rename"
        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zk-muted transition hover:bg-zk-chip hover:text-zk-text"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </span>
  );
}
