"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { AGENT_TAGLINE_MAX } from "@/lib/validations/agent-profile";
import { setAgentTaglineAction } from "./actions";

/** The agent's short description under its name, edited in place (#agent-profile): a pencil on hover, Enter saves, Escape cancels. */
export function AgentTaglineEdit({ agentId, tagline }: { agentId: string; tagline: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    if (draft === null) return;
    if (draft.trim() === (tagline ?? "")) {
      setDraft(null);
      return;
    }
    startTransition(async () => {
      const result = await setAgentTaglineAction(agentId, draft);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast("Short description saved.", "success");
      setDraft(null);
      router.refresh();
    });
  }

  if (draft !== null) {
    return (
      <input
        // Shown because its pencil (or +) was just pressed: the focus follows that.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        aria-label="Short description"
        value={draft}
        disabled={pending}
        maxLength={AGENT_TAGLINE_MAX}
        placeholder="One line about what it does"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setDraft(null);
          }
        }}
        className="w-full max-w-xl rounded-control border border-zk-border bg-zk-surface px-2 py-1 text-base text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
      />
    );
  }

  return (
    <p className="group/tagline flex items-center gap-1.5 text-base text-zk-text">
      {tagline ? tagline : <span className="text-zk-muted">Add a short description</span>}
      <button
        type="button"
        onClick={() => setDraft(tagline ?? "")}
        aria-label="Edit short description"
        title="Edit"
        className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-zk-muted transition hover:bg-zk-chip hover:text-zk-text focus-visible:opacity-100 ${
          tagline ? "opacity-0 group-hover/tagline:opacity-100" : ""
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </p>
  );
}
