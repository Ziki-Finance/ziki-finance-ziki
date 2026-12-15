"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { copyText } from "@/lib/clipboard";
import {
  inviteByEmailAction,
  resetShareLinkAction,
  revokeShareLinkAction,
  type InviteByEmailActionResult,
  type InviteOutcome,
} from "@/app/(app)/organisations/actions";

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong";
/** Matches INVITE_BATCH_MAX in the action, which refuses more. */
const BATCH_MAX = 20;
const methods = [
  { id: "email", label: "Invite by email" },
  { id: "link", label: "Invite by link" },
] as const;
type InviteMethod = (typeof methods)[number]["id"];

function outcomeNote(outcome: Extract<InviteOutcome, { ok: true }>): string {
  switch (outcome.delivery) {
    case "emailed":
      return "emailed";
    case "manual":
      return "email isn't set up here: send them the link";
  }
}

/**
 * Invite (#team): the button at the right of the Team page's heading, opening one dialog with both ways in. Invite one
 * or many people by email, each with their own single-use link; or copy the organisation's one invite link
 * (#invite-link), which works until it is reset (the old one stops working) or turned off.
 */
export function InviteModal({ organisationId, organisationName, inviteTtlDays, link }: {
  organisationId: string;
  organisationName: string;
  inviteTtlDays: number;
  /** The organisation's invite link that works now, or null. */
  link: { id: string; url: string | null; useCount: number } | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<InviteMethod>("email");
  const [emails, setEmails] = useState("");
  const [result, inviteAction, inviting] = useActionState<InviteByEmailActionResult | undefined, FormData>(async (previous, formData) => {
    const next = await inviteByEmailAction(previous, formData);
    if ("outcomes" in next && next.outcomes.every((outcome) => outcome.ok)) setEmails("");
    router.refresh();
    return next;
  }, undefined);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [resetting, startReset] = useTransition();

  const copy = async (url: string) => toast((await copyText(url)) ? "Invite link copied." : "Couldn't copy. Select the link and copy it.");
  const reset = () =>
    startReset(async () => {
      setLinkError(null);
      const next = await resetShareLinkAction(organisationId);
      if (!next.ok) setLinkError(next.error);
      router.refresh();
    });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex h-9 items-center gap-1.5 rounded-control bg-electric-blue-strong px-4 text-sm font-semibold text-white transition hover:bg-zk-ink ${focus}`}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Invite
      </button>
      {/* The header below shows the title beside its close button, so the dialog's own heading is for screen readers. */}
      <Modal
        isOpen={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setMethod("email");
        }}
        title={`Invite people to ${organisationName}`}
        hideTitle
        size="md"
        className="p-0!"
      >
        {(close) => (
          <div className="flex flex-col gap-5 p-4 sm:gap-6 sm:p-6">
            <header className="flex items-start justify-between gap-4">
              <p aria-hidden="true" className="m-0 min-w-0 break-words py-1.5 text-lg font-bold leading-6 text-zk-text">
                Invite people to {organisationName}
              </p>
              <button type="button" onClick={close} aria-label="Close" className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full text-zk-muted hover:bg-zk-chip hover:text-zk-text ${focus}`}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </header>

            <div
              role="tablist"
              aria-label="Invitation method"
              className="grid grid-cols-2 items-stretch gap-1 rounded-panel bg-zk-bg p-1"
            >
              {methods.map(({ id, label }) => (
                <button
                  key={id}
                  id={`invite-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={method === id}
                  aria-controls={`invite-panel-${id}`}
                  tabIndex={method === id ? 0 : -1}
                  onClick={() => setMethod(id)}
                  onKeyDown={(event) => {
                    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                    event.preventDefault();
                    const next = event.key === "Home" ? "email" : event.key === "End" ? "link" : id === "email" ? "link" : "email";
                    setMethod(next);
                    document.getElementById(`invite-tab-${next}`)?.focus();
                  }}
                  className={`min-h-10 rounded-control px-3 py-2 text-sm font-semibold transition ${focus} ${method === id ? "bg-zk-surface text-zk-text shadow-sm" : "text-zk-muted hover:text-zk-text"}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div id="invite-panel-email" role="tabpanel" aria-labelledby="invite-tab-email" hidden={method !== "email"}>
              <form action={inviteAction} className="flex flex-col gap-4">
                <input type="hidden" name="organisationId" value={organisationId} />
                <div className="flex flex-col gap-2">
                  <label htmlFor="invite-emails" className="block text-sm font-semibold text-zk-text">Email addresses</label>
                  <textarea
                    id="invite-emails"
                    name="emails"
                    rows={3}
                    aria-describedby="invite-email-hint"
                    value={emails}
                    onChange={(event) => setEmails(event.target.value)}
                    placeholder="ada@example.com, bob@example.com"
                    disabled={inviting}
                    className="w-full rounded-control border border-zk-border bg-zk-surface px-3 py-2 text-sm text-zk-text"
                  />
                  <p id="invite-email-hint" className="m-0 text-xs leading-relaxed text-zk-muted">Enter up to {BATCH_MAX} addresses, separated by commas or new lines. Each invitation is single-use and expires after {inviteTtlDays} days.</p>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" disabled={inviting || !emails.trim()}>{inviting ? "Sending…" : "Send invitations"}</Button>
                </div>
                {result && "error" in result ? <p role="alert" className="m-0 text-sm text-zk-bad-fg">{result.error}</p> : null}
                {result && "outcomes" in result ? (
                  <ul role="status" className="m-0 list-none space-y-1 p-0 text-sm">
                    {result.outcomes.map((outcome) => (
                      <li key={outcome.email} className="flex flex-wrap items-center gap-x-2">
                        <span className={outcome.ok ? "text-zk-ok-fg" : "text-zk-bad-fg"} aria-hidden="true">{outcome.ok ? "✓" : "✕"}</span>
                        <span className="font-medium text-zk-text">{outcome.email}</span>
                        <span className="text-zk-muted">{outcome.ok ? outcomeNote(outcome) : outcome.error}</span>
                        {outcome.ok && outcome.delivery === "manual" ? (
                          <button type="button" onClick={() => void copy(outcome.link)} className={`text-xs font-semibold text-zk-accent hover:underline ${focus}`}>Copy their link</button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </form>
            </div>

            <div id="invite-panel-link" role="tabpanel" aria-labelledby="invite-tab-link" hidden={method !== "link"}>
              <section aria-labelledby="invite-link" className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <h3 id="invite-link" className="m-0 text-sm font-semibold text-zk-text">Organisation invite link</h3>
                  <p className="m-0 text-sm leading-relaxed text-zk-muted">Anyone with the link can sign in and join as a member. The link stays active until you replace it or turn it off.</p>
                </div>
                {link?.url ? (
                  <>
                    <div className="flex flex-col items-stretch gap-2 sm:flex-row">
                      <input readOnly value={link.url} aria-label="Invite link" onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 rounded-control border border-zk-border bg-zk-bg px-3 py-2 font-mono text-xs text-zk-text" />
                      <Button type="button" onClick={() => void copy(link.url!)} className="shrink-0 whitespace-nowrap">Copy link</Button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-zk-muted">
                      <span>{link.useCount} joined with it</span>
                      <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
                        <button type="button" onClick={reset} disabled={resetting} className={`font-semibold text-zk-accent hover:underline disabled:opacity-60 ${focus}`}>
                          {resetting ? "Making a new link…" : "Get a new link"}
                        </button>
                        <form action={async (formData) => { await revokeShareLinkAction(formData); router.refresh(); }} className="inline">
                          <input type="hidden" name="linkId" value={link.id} />
                          <ConfirmSubmitButton
                            variant="danger-secondary"
                            confirm={{ title: "Turn off the invite link?", body: "Nobody else can join with it. People who already joined stay members.", confirmLabel: "Turn off" }}
                          >
                            Turn off
                          </ConfirmSubmitButton>
                        </form>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-end">
                    <Button type="button" variant="secondary" onClick={reset} disabled={resetting}>{resetting ? "Making a link…" : "Create invite link"}</Button>
                  </div>
                )}
                {linkError ? <p role="alert" className="m-0 text-sm text-zk-bad-fg">{linkError}</p> : null}
              </section>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
