"use client";

import { useEffect, useRef } from "react";
import { useAgentModal } from "./agent-modal";

/**
 * The agent's name in its modal, with a pencil beside it (#agent-profile): the pencil turns the name into a field,
 * and the modal's Close becomes Save until it is saved or Escape puts the name back.
 */
export function AgentNameEdit({ name }: { name: string }) {
  const modal = useAgentModal();
  const inputRef = useRef<HTMLInputElement>(null);
  const editing = modal?.draftName !== null && modal?.draftName !== undefined;

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  if (!modal) return <h1 className="break-words text-3xl font-extrabold tracking-tight text-zk-text">{name}</h1>;

  return editing ? (
    <input
      ref={inputRef}
      aria-label="Agent name"
      value={modal.draftName ?? ""}
      maxLength={80}
      onChange={(event) => modal.setDraftName(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void modal.save();
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          modal.setDraftName(null);
        }
      }}
      className="min-w-0 rounded-control border border-zk-border bg-zk-surface px-2 py-0.5 text-3xl font-extrabold tracking-tight text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
    />
  ) : (
    <span className="inline-flex items-center gap-2">
      <h1 className="break-words text-3xl font-extrabold tracking-tight text-zk-text">{name}</h1>
      <button
        type="button"
        onClick={() => modal.setDraftName(name)}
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
