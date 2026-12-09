"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { agentModalHref } from "@/lib/header-nav";
import { setAgentUsernameAction } from "@/app/(app)/agent/[username]/actions";

/**
 * The agent's @username in its modal's header (#agent-profile): hovering shows a pencil that turns it into a field.
 * Enter saves (the modal moves to the new address), Escape puts it back.
 */
export function AgentUsernameEdit({ agentId, username }: { agentId: string; username: string }) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    if (draft === null) return;
    const next = draft.trim().replace(/^@/, "");
    if (!next || next === username) {
      setDraft(null);
      return;
    }
    startTransition(async () => {
      const result = await setAgentUsernameAction(agentId, next);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(`Username is now @${result.username}.`, "success");
      setDraft(null);
      router.replace(agentModalHref(result.username), { scroll: false });
    });
  }

  if (draft !== null) {
    return (
      <span className="inline-flex items-center gap-1 text-base text-zk-muted">
        @
        <input
          // Shown because its pencil (or +) was just pressed: the focus follows that.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          aria-label="Username"
          value={draft}
          disabled={pending}
          maxLength={40}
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
          className="w-48 rounded-control border border-zk-border bg-zk-surface px-2 py-0.5 text-base text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
        />
      </span>
    );
  }

  return (
    <span className="group/username inline-flex items-center gap-1">
      <span className="text-base text-zk-muted">@{username}</span>
      <button
        type="button"
        onClick={() => setDraft(username)}
        aria-label="Edit username"
        title="Edit username"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-zk-muted opacity-0 transition hover:bg-zk-chip hover:text-zk-text focus-visible:opacity-100 group-hover/username:opacity-100"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </span>
  );
}
