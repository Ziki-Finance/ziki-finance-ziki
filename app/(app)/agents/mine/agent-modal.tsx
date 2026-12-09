"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MANAGE_AGENTS_HREF } from "@/lib/header-nav";
import { agentsPrimaryBtn, agentsSecondaryBtn } from "@/app/(app)/settings/agents/agents-ui";
import { useToast } from "@/components/ui/toast";
import { renameAgentAction } from "@/app/(app)/agent/[username]/actions";

type AgentModalState = {
  /** The name being typed, or null when the name isn't being edited. */
  draftName: string | null;
  setDraftName: (name: string | null) => void;
  save: () => Promise<void>;
};
const AgentModalContext = createContext<AgentModalState | null>(null);

/** The open agent modal's edit state, for the name field in it; null outside the modal. */
export function useAgentModal() {
  return useContext(AgentModalContext);
}

/**
 * One of your agents, over My agents (#agent-profile): everything its page has, in a pop-up. Closing it (the ×,
 * Escape or a click outside) goes back to the list; the address (/agents/mine?agent=…) opens it again.
 */
export function AgentModal({
  agentId,
  name,
  children,
  toolbarStart,
  toolbarEnd,
}: {
  agentId: string;
  name: string;
  children: ReactNode;
  /** The toolbar's left end: Delete. */
  toolbarStart?: ReactNode;
  /** Beside Close on the right: the copy buttons. */
  toolbarEnd?: ReactNode;
}) {
  const router = useRouter();
  const toast = useToast();
  const panelRef = useRef<HTMLDivElement>(null);
  // While the name is being edited, Close is Save.
  const [draftName, setDraftName] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const editingRef = useRef(false);
  useEffect(() => {
    editingRef.current = draftName !== null;
  }, [draftName]);

  const save = async () => {
    if (draftName === null) return;
    const next = draftName.trim();
    if (!next || next === name) {
      setDraftName(null);
      return;
    }
    startSave(async () => {
      const result = await renameAgentAction(agentId, next);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(`Renamed to ${result.name}.`, "success");
      setDraftName(null);
      router.refresh();
    });
  };

  useEffect(() => {
    const close = () => router.push(MANAGE_AGENTS_HREF, { scroll: false });
    const onKey = (event: KeyboardEvent) => {
      // Escape inside a dialog of its own (the avatar library) closes only that; while renaming, it cancels the rename.
      if (event.key === "Escape" && !document.querySelector("dialog[open]") && !editingRef.current) close();
    };
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [router]);

  return (
    <AgentModalContext.Provider value={{ draftName, setDraftName, save }}>
    {/* A click on the backdrop closes it, for the mouse; Escape and the × do the same from the keyboard. */}
    {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 px-3 py-6 sm:px-6 sm:py-10"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && draftName === null) router.push(MANAGE_AGENTS_HREF, { scroll: false });
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={name}
        className="relative mx-auto w-full max-w-5xl rounded-[1.25rem] border border-zk-border bg-zk-bg shadow-2xl outline-none"
      >
        <div className="p-2 sm:p-3">
        <Link
          href={MANAGE_AGENTS_HREF}
          scroll={false}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full text-zk-muted transition hover:bg-zk-chip hover:text-zk-text focus-visible:outline-2 focus-visible:outline-electric-blue"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </Link>
        {children}
        </div>
        {/* The toolbar: Delete on the left, Close on the right; it stays in view at the bottom while the rest scrolls. */}
        <div className="sticky bottom-0 flex items-center justify-between gap-3 rounded-b-panel border-t border-zk-border bg-zk-surface px-4 py-3 sm:px-8">
          <div>{toolbarStart}</div>
          <div className="flex flex-wrap items-center justify-end gap-2">
          {toolbarEnd}
          {draftName !== null ? (
            <button type="button" onClick={() => void save()} disabled={saving} className={agentsPrimaryBtn}>
              {saving ? "Saving…" : "Save"}
            </button>
          ) : (
            <Link href={MANAGE_AGENTS_HREF} scroll={false} className={agentsSecondaryBtn}>
              Close
            </Link>
          )}
          </div>
        </div>
      </div>
    </div>
    </AgentModalContext.Provider>
  );
}
