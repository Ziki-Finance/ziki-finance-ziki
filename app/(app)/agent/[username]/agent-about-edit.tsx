"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { AGENT_ABOUT_MAX } from "@/lib/validations/agent-profile";
import { agentsMutedClass, agentsPrimaryBtn, agentsSecondaryBtn } from "@/app/(app)/settings/agents/agents-ui";
import { AboutText } from "./about-text";
import { setAgentAboutAction } from "./actions";

/** The agent's About me, edited in place (#agent-profile): a pencil opens it, Save keeps it, Cancel puts it back. */
export function AgentAboutEdit({ agentId, agentName, about }: { agentId: string; agentName: string; about: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    if (draft === null) return;
    startTransition(async () => {
      const result = await setAgentAboutAction(agentId, draft.trim());
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast("About me saved.", "success");
      setDraft(null);
      router.refresh();
    });
  }

  if (draft !== null) {
    return (
      <div className="space-y-2">
        <Textarea
          aria-label="About me"
          // Shown because its pencil (or +) was just pressed: the focus follows that.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          rows={5}
          value={draft}
          maxLength={AGENT_ABOUT_MAX}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Escape cancels the edit, not the modal.
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setDraft(null);
            }
          }}
          className="rounded-xl border-zk-border bg-zk-surface text-zk-text"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs tabular-nums text-zk-muted">
            {draft.length}/{AGENT_ABOUT_MAX}
          </span>
          <span className="inline-flex gap-2">
            <button type="button" onClick={() => setDraft(null)} disabled={pending} className={agentsSecondaryBtn}>
              Cancel
            </button>
            <button type="button" onClick={save} disabled={pending} className={agentsPrimaryBtn}>
              {pending ? "Saving…" : "Save"}
            </button>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="group/about relative pr-9">
      {about ? <AboutText text={about} /> : <p className={agentsMutedClass}>{agentName} hasn&apos;t written about itself yet.</p>}
      <button
        type="button"
        onClick={() => setDraft(about ?? "")}
        aria-label="Edit About me"
        title="Edit"
        className="absolute right-0 top-0 inline-flex h-8 w-8 items-center justify-center rounded-full text-zk-muted transition hover:bg-zk-chip hover:text-zk-text"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    </div>
  );
}
