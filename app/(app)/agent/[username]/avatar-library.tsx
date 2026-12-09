"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AgentAvatar, AgentFullFigure } from "@/components/agent-avatar";
import { useToast } from "@/components/ui/toast";
import { avatarFor } from "@/lib/agents/avatars";
import { agentsMutedClass, agentsSecondaryBtn } from "@/app/(app)/settings/agents/agents-ui";
import { setAgentAvatarAction } from "./actions";

export type LibraryAvatar = { id: string; name: string };

/**
 * The agent's avatar on its page, for its owner (#avatar-library): with a pencil badge, it opens the avatar library
 * in a pop-up. Picking one links the agent to it at once, and it is drawn as that character wherever it shows.
 */
export function AvatarLibrary({
  agentId,
  agentName,
  avatar,
  avatars,
  size = 120,
  fullLength = false,
}: {
  agentId: string;
  agentName: string;
  /** The avatar it is linked to now. */
  avatar: string | null;
  /** The library, first to last. */
  avatars: LibraryAvatar[];
  size?: number;
  /** Show its whole figure, head to toe, as the button (in the modal on My agents); `size` is then its height. */
  fullLength?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(avatarFor(agentId, avatar));
  const [pending, startTransition] = useTransition();

  // showModal() gives the focus trap, inert background and Escape handling.
  useEffect(() => {
    if (open) dialogRef.current?.showModal();
  }, [open]);

  function pick(next: string) {
    setOpen(false);
    if (next === current) return;
    const previous = current;
    setCurrent(next as typeof current);
    startTransition(async () => {
      const result = await setAgentAvatarAction(agentId, next);
      if (!result.ok) {
        setCurrent(previous);
        toast(result.error, "error");
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex shrink-0 flex-col items-center">
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={pending}
        aria-haspopup="dialog"
        aria-label={`Change ${agentName}'s avatar`}
        title="Change its avatar"
        className={`group relative shrink-0 ${fullLength ? "rounded-2xl" : "rounded-full"} transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue focus-visible:ring-offset-2 disabled:cursor-wait motion-reduce:hover:scale-100`}
      >
        {fullLength ? (
          <AgentFullFigure agentId={agentId} avatar={current} height={size} />
        ) : (
          <AgentAvatar agentId={agentId} avatar={current} size={size} />
        )}
        <span
          className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-zk-surface bg-electric-blue-strong text-white"
          aria-hidden="true"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </span>
      </button>

      {open ? (
        <dialog
          ref={dialogRef}
          aria-labelledby="avatar-library-title"
          // Escape reaches us as `cancel`.
          onCancel={(event) => {
            event.preventDefault();
            setOpen(false);
          }}
          className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-panel border border-zk-border bg-zk-surface p-6 text-zk-text shadow-none backdrop:bg-black/50"
        >
          <h2 id="avatar-library-title" className="text-lg font-extrabold">
            Avatar library
          </h2>
          <p className={`mt-1 ${agentsMutedClass}`}>Pick the avatar {agentName} shows as, here, in the agents bar and wherever it appears.</p>
          <div role="radiogroup" aria-label="Avatars" className="mt-5 grid grid-cols-3 gap-3">
            {avatars.map((option) => {
              const on = option.id === current;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => pick(option.id)}
                  className={`flex flex-col items-center gap-2 rounded-2xl p-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue ${
                    on ? "bg-zk-tint text-zk-accent ring-2 ring-electric-blue-strong" : "text-zk-text2 hover:bg-zk-chip"
                  }`}
                >
                  <AgentAvatar agentId={agentId} avatar={option.id} size={84} />
                  {option.name}
                </button>
              );
            })}
          </div>
          <div className="mt-5 flex justify-end">
            <button type="button" onClick={() => setOpen(false)} className={agentsSecondaryBtn}>
              Cancel
            </button>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
