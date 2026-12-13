"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { copyText } from "@/lib/clipboard";
import { checkAgentConnectedAction, reconnectAgentAction } from "./actions";
import { DancingAgent, PromptPreview, WaitingLine } from "./connect-agent-flow";
import { agentsMutedClass, agentsPrimaryBtn, agentsSecondaryBtn } from "../agents-ui";

type Step = "copy" | "connected";

/** How often the modal asks whether the agent has called in. */
const POLL_MS = 2000;
/** How long the confirmation stays up before the dialog closes. */
const CLOSE_AFTER_MS = 2500;

/**
 * Connect agent for an agent that already exists (#427), on My agents and on its
 * own page: a modal with the instructions in a text box to copy into your local
 * AI. It waits for the agent to call in from the moment the text is ready
 * (nothing to press after pasting), shows the dancing robot, then refreshes
 * the current page. Existing connections keep working.
 */
export function ConnectAgentModalButton({
  agentId,
  agentName,
  label = "Reconnect",
  className = agentsSecondaryBtn,
  startOpen = false,
}: {
  agentId: string;
  agentName: string;
  label?: string;
  className?: string;
  startOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>{label}</button>
      {open && <ReconnectDialog key={agentId} agentId={agentId} name={agentName} close={() => setOpen(false)}
        connected={() => { setOpen(false); router.refresh(); }} />}
    </>
  );
}

function ReconnectDialog({ agentId, name, close, connected }: {
  agentId: string; name: string; close: () => void; connected: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>("copy");
  const [session, setSession] = useState<{ setupText: string; keyId: string; since: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    let cancelled = false;
    const start = setTimeout(async () => {
      const result = await reconnectAgentAction(agentId).catch(() => ({
        ok: false as const, error: "Could not load the prompt. Close and try again.",
      }));
      if (cancelled) return;
      if (result.ok) setSession(result);
      else setError(result.error);
    }, 0);
    return () => { clearTimeout(start); cancelled = true; };
  }, [agentId]);

  useEffect(() => {
    if (!session || step !== "copy") return;
    let cancelled = false;
    const check = async () => {
      const result = await checkAgentConnectedAction(agentId, session.since, undefined, session.keyId)
        .catch(() => ({ connected: false as const }));
      if (cancelled) return;
      if (result.connected) setStep("connected");
      else timer = setTimeout(check, POLL_MS);
    };
    let timer = setTimeout(check, POLL_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [agentId, session, step]);

  useEffect(() => {
    if (step !== "connected") return;
    const timer = setTimeout(connected, CLOSE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [step, connected]);

  async function copy() {
    if (!session) return;
    const ok = await copyText(session.setupText);
    setCopied(ok);
    setError(ok ? null : "Couldn't copy. Select the prompt and copy it manually.");
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="connect-modal-title" onCancel={close}
      className="m-auto max-h-[90dvh] w-[min(38rem,calc(100vw-2rem))] overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-6 text-zk-text shadow-none backdrop:bg-black/50">
      {step === "copy" ? (
        <div className="space-y-4">
          <h2 id="connect-modal-title" className="text-lg font-extrabold">Reconnect {name}</h2>
          <p className={agentsMutedClass}>Paste this into your agent and send it. Your existing connections stay active. Keep this prompt private.</p>
          {session ? <PromptPreview name={name} text={session.setupText} copied={copied} onCopy={copy} />
            : !error && <p role="status">Loading prompt…</p>}
          {error && <p role="alert" className="text-sm text-zk-bad-fg">{error}</p>}
          {session && <WaitingLine name={name} />}
          <div className="flex justify-end">
            <button type="button" onClick={close} className={agentsSecondaryBtn}>Close</button>
          </div>
        </div>
      ) : (
        <div className="zk-dance-pop space-y-3 py-2 text-center" role="status">
          <DancingAgent />
          <h2 id="connect-modal-title" className="text-xl font-extrabold">{name} connected</h2>
        </div>
      )}
    </dialog>
  );
}
