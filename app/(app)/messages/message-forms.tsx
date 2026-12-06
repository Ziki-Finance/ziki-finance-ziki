"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { openSessionAction, sendThreadMessageAction, type SendMessageActionResult } from "./actions";

const field =
  "w-full rounded-control border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text placeholder:text-zk-muted focus:border-electric-blue focus:outline-none focus:ring-2 focus:ring-electric-blue/20";
const primary =
  "inline-flex h-9 items-center justify-center rounded-control bg-electric-blue-strong px-4 text-[13px] font-semibold text-white hover:bg-zk-ink disabled:opacity-60";
const secondary =
  "inline-flex h-9 items-center justify-center rounded-control border border-zk-border bg-zk-surface px-3 text-[13px] font-semibold text-zk-text hover:bg-zk-chip disabled:opacity-60";

/** The composer at the foot of a thread (#messages). Without a thread id it writes to the agent's default thread. */
export function MessageComposer({
  agentId,
  threadId,
  agentName,
  maxLength,
}: {
  agentId: string;
  threadId?: string;
  agentName: string;
  maxLength: number;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState<SendMessageActionResult | undefined, FormData>(sendThreadMessageAction, undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!result?.ok) return;
    form.current?.reset();
    // The default thread is made by the first message: open it.
    if (!threadId) router.push(`/messages?thread=${encodeURIComponent(result.threadId)}`);
  }, [result, threadId, router]);
  const error = result && !result.ok ? result.error : null;

  return (
    <form ref={form} action={action} className="flex flex-col gap-2">
      <input type="hidden" name="agentId" value={agentId} />
      {threadId ? <input type="hidden" name="threadId" value={threadId} /> : null}
      <label htmlFor="message-body" className="sr-only">
        Message to {agentName}
      </label>
      <textarea
        id="message-body"
        name="body"
        rows={3}
        required
        maxLength={maxLength}
        placeholder={`Write to ${agentName}…`}
        className={field}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "message-error" : undefined}
      />
      <div className="flex items-center justify-between gap-2">
        {error ? (
          <p id="message-error" role="alert" className="m-0 text-sm font-medium text-zk-bad-fg">
            {error}
          </p>
        ) : (
          <span className="text-xs text-zk-muted">It reads this first when it comes online.</span>
        )}
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}

/** "New session" (#messages): a fresh thread with the agent, titled by you. */
export function NewSessionButton({ agentId, agentName }: { agentId: string; agentName: string }) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const create = () => {
    setError(null);
    startTransition(async () => {
      const result = await openSessionAction({ agentId, title: title.trim() || undefined });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      dialogRef.current?.close();
      setTitle("");
      router.push(`/messages?thread=${encodeURIComponent(result.threadId)}`);
    });
  };

  return (
    <>
      <button type="button" className={secondary} onClick={() => dialogRef.current?.showModal()}>
        New session
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="new-session-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
      >
        <form
          className="flex flex-col gap-3 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <h2 id="new-session-title" className="m-0 text-[15px] font-bold text-zk-text">
            New session with {agentName}
          </h2>
          <p className="m-0 text-[13px] text-zk-text2">
            A separate thread, for one piece of work. Everything else stays in its one long thread with you.
          </p>
          <label className="flex flex-col gap-1 text-[13px] font-semibold text-zk-text2">
            Title
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="What it is about" className={field} />
          </label>
          {error ? (
            <p role="alert" className="m-0 text-[13px] font-medium text-zk-bad-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className={secondary} onClick={() => dialogRef.current?.close()}>
              Cancel
            </button>
            <button type="submit" disabled={pending} className={primary}>
              {pending ? "Opening…" : "Open session"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
