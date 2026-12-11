"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LocalTime } from "@/components/local-time";
import { BASE_PATH } from "@/lib/base-path";
import { addPlanSuggestionAction, approveSharedPlanAction, foldPlanSuggestionAction, setPlanPublicAction, sharedPlanSuggestionAction } from "@/app/actions/ticket-plan";
import type { PlanSuggestion } from "@/lib/ticket-plan";

/**
 * #1713: a plan's link and its edit suggestions. Invite opens the plan's link (an unguessable UUID), private by default;
 * made public, anyone with it can read the plan and suggest edits without joining. Agents suggest edits through the
 * API. Suggestions are apart from the ticket's suggestions, never go through Ziki's LLM, and are folded into the plan by
 * people on the ticket, the agent holding it, or a manager agent.
 */

/** The plan's edit suggestions, oldest first; `onFold` adds Fold into plan to the ones not folded yet. */
export function PlanSuggestionList({ suggestions, onFold, pending = false }: { suggestions: PlanSuggestion[]; onFold?: (id: string) => void; pending?: boolean }) {
  if (!suggestions.length) return <p className="m-0 mb-3 text-[13px] text-zk-muted">No edit suggestions yet.</p>;
  return (
    <ul className="m-0 mb-3 flex list-none flex-col gap-2 p-0" data-testid="plan-suggestions">
      {suggestions.map((suggestion) => (
        <li key={suggestion.id} className={`rounded-xl border border-zk-border px-3.5 py-2.5 ${suggestion.folded ? "opacity-70" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-[12.5px] text-zk-muted">
              <span className="font-semibold text-zk-text">{suggestion.by}</span>
              {suggestion.from !== "person" ? <span className="ml-1 rounded-full bg-zk-chip px-1.5 py-0.5 text-[11px]">{suggestion.from === "agent" ? "Agent" : "Guest"}</span> : null}
              {" · "}<LocalTime date={suggestion.at} />
              {suggestion.folded ? <> · folded into the plan by {suggestion.folded.by}</> : null}
            </p>
            {onFold && !suggestion.folded ? (
              <button type="button" disabled={pending} onClick={() => onFold(suggestion.id)} className="h-7 rounded-full border border-zk-border px-3 text-[12px] font-semibold text-zk-text hover:bg-zk-chip disabled:opacity-50">
                Fold into plan
              </button>
            ) : null}
          </div>
          <p className="m-0 mt-1 whitespace-pre-wrap text-[13.5px] text-zk-text">{suggestion.body}</p>
        </li>
      ))}
    </ul>
  );
}

/** The plan's edit suggestions on the ticket page: read, fold into the plan, and add one. */
export function PlanSuggestions({ bugId, planId, suggestions, canTakePart }: { bugId: string; planId: string; suggestions: PlanSuggestion[]; canTakePart: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (action: () => Promise<{ ok: true } | { error: string }>, after?: () => void) => {
    setError(null);
    start(async () => {
      const result = await action();
      if ("error" in result) setError(result.error);
      else after?.();
      router.refresh();
    });
  };
  const open = suggestions.filter((c) => !c.folded).length;
  return (
    <details className="mt-4 border-t border-zk-border pt-3" open={open > 0}>
      <summary className="cursor-pointer text-[12.5px] font-semibold text-zk-text2">
        Plan Edit Suggestions ({suggestions.length}){open ? ` · ${open} not folded in` : ""}
      </summary>
      <div className="mt-3">
        <PlanSuggestionList suggestions={suggestions} pending={pending} onFold={canTakePart ? (id) => run(() => foldPlanSuggestionAction(bugId, planId, id)) : undefined} />
        {canTakePart ? (
          <div className="flex items-end gap-2">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Suggest an edit to this plan" placeholder="Suggest an edit to this plan…" className="min-h-[40px] flex-1 resize-y rounded-lg border border-zk-border bg-zk-surface px-3 py-2 text-[13.5px] text-zk-text" />
            <button type="button" disabled={pending || !text.trim()} onClick={() => run(() => addPlanSuggestionAction(bugId, planId, text), () => setText(""))} className="h-9 rounded-full bg-zk-text px-4 text-[13px] font-semibold text-zk-surface disabled:opacity-50">
              Suggest
            </button>
          </div>
        ) : null}
        {error ? <p role="alert" className="m-0 mt-2 text-[13px] text-zk-bad-fg">{error}</p> : null}
      </div>
    </details>
  );
}

/** The suggestion box on the plan's own page; a guest gives their name. */
export function SharedPlanSuggestionForm({ token, asGuest, approvedByMe = false }: { token: string; asGuest: boolean; approvedByMe?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [approved, setApproved] = useState(approvedByMe);
  const [pending, start] = useTransition();
  // "I approve this plan, go ahead": one click, or with the name above for a guest. It counts for the plan as it is now.
  const approve = () => {
    setError(null);
    start(async () => {
      const result = await approveSharedPlanAction(token, name);
      if ("error" in result) setError(result.error);
      else setApproved(true);
      router.refresh();
    });
  };
  const send = () => {
    setError(null);
    start(async () => {
      const result = await sharedPlanSuggestionAction(token, text, name);
      if ("error" in result) setError(result.error);
      else {
        setText("");
        setSent(true);
      }
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-2">
      {asGuest ? (
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Your name" placeholder="Your name" className="h-10 rounded-lg border border-zk-border bg-zk-surface px-3 text-[14px] text-zk-text" />
      ) : null}
      <textarea value={text} onChange={(e) => { setText(e.target.value); setSent(false); }} rows={3} maxLength={4000} aria-label="Your edit suggestion" placeholder="Suggest an edit to this plan…" className="rounded-lg border border-zk-border bg-zk-surface px-3 py-2 text-[14px] text-zk-text" />
      <div className="flex items-center justify-between gap-2">
        {approved ? (
          <span className="text-[12.5px] font-semibold text-zk-ok-fg" data-testid="plan-approved">👍 You approved this plan</span>
        ) : (
          <button
            type="button"
            disabled={pending || (asGuest && !name.trim())}
            onClick={approve}
            title={asGuest && !name.trim() ? "Write your name first" : undefined}
            data-testid="plan-approve"
            className="h-8 rounded-full border border-zk-ok-fg/40 bg-zk-ok-bg px-3 text-[12.5px] font-semibold text-zk-ok-fg transition hover:border-zk-ok-fg disabled:opacity-50"
          >
            👍 I approve this plan, go ahead
          </button>
        )}
        <button type="button" disabled={pending || !text.trim() || (asGuest && !name.trim())} onClick={send} className="h-9 rounded-full bg-zk-text px-4 text-[13px] font-semibold text-zk-surface disabled:opacity-50">
          {pending ? "Sending…" : "Suggest edit"}
        </button>
      </div>
      {sent || asGuest ? <span className="text-[12.5px] text-zk-muted">{sent ? "Thanks: your suggestion is on the plan." : "The team reads every suggestion and may fold it into the plan."}</span> : null}
      {error ? <p role="alert" className="m-0 text-[13px] text-zk-bad-fg">{error}</p> : null}
    </div>
  );
}

/** Invite, at the bottom of a plan: a dialog with the plan's link, private or public. */
export function PlanInvite({ bugId, planId, shareToken, isPublic, canTakePart }: { bugId: string; planId: string; shareToken: string; isPublic: boolean; canTakePart: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  // Only read once the dialog is open, in the browser.
  const link = `${typeof window === "undefined" ? "" : window.location.origin}${BASE_PATH}/plan/${shareToken}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Couldn't copy: select the link and copy it.");
    }
  };
  const setPublic = (next: boolean) => {
    setError(null);
    start(async () => {
      const result = await setPlanPublicAction(bugId, planId, next);
      if ("error" in result) setError(result.error);
      router.refresh();
    });
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zk-border px-3 text-[13px] font-semibold text-zk-text2 hover:bg-zk-chip" data-testid="plan-invite">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></svg>
        Invite to Review
      </button>
      {open ? (
        <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="plan-invite-title" className="w-full max-w-lg rounded-panel bg-zk-surface p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="plan-invite-title" className="m-0 text-[16px] font-bold text-zk-text">Invite to review this plan</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="inline-flex h-7 w-7 items-center justify-center rounded-full text-zk-muted hover:bg-zk-chip hover:text-zk-text">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
            </div>
            <label className="mb-1 block text-[12px] font-semibold text-zk-text2" htmlFor={`plan-link-${planId}`}>The plan&apos;s link</label>
            <div className="flex gap-2">
              <input id={`plan-link-${planId}`} readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="h-9 min-w-0 flex-1 rounded-lg border border-zk-border bg-zk-bg px-3 font-mono text-[12.5px] text-zk-text" />
              <button type="button" onClick={copy} className="h-9 rounded-full bg-zk-text px-4 text-[13px] font-semibold text-zk-surface">{copied ? "Copied" : "Copy"}</button>
            </div>
            <fieldset className="mt-4 flex flex-col gap-2" disabled={!canTakePart || pending}>
              <legend className="mb-1 text-[12px] font-semibold text-zk-text2">Who can open it</legend>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zk-border px-3 py-2.5 has-[:checked]:border-zk-text">
                <input type="radio" name={`plan-access-${planId}`} checked={!isPublic} onChange={() => setPublic(false)} className="mt-1" />
                <span><span className="block text-[13.5px] font-semibold text-zk-text">Private</span><span className="block text-[12.5px] text-zk-muted">Only people on this ticket.</span></span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zk-border px-3 py-2.5 has-[:checked]:border-zk-text">
                <input type="radio" name={`plan-access-${planId}`} checked={isPublic} onChange={() => setPublic(true)} className="mt-1" />
                <span><span className="block text-[13.5px] font-semibold text-zk-text">Anyone with the link</span><span className="block text-[12.5px] text-zk-muted">They can read the plan and its designs and suggest edits, without joining. Their suggestions wait under the plan until someone folds them in.</span></span>
              </label>
            </fieldset>
            {error ? <p role="alert" className="m-0 mt-2 text-[13px] text-zk-bad-fg">{error}</p> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * A plan's designs, at the top of the plan: small previews that open in a popup, with ← and → between them. With
 * `onRemove` (while the plan is edited), each has a × that takes it off the plan.
 */
export function PlanDesigns({ designs, onRemove }: { designs: { id: string; filename: string; url: string }[]; onRemove?: (id: string) => void }) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (shown === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShown(null);
      if (event.key === "ArrowRight") setShown((i) => (i === null ? i : (i + 1) % designs.length));
      if (event.key === "ArrowLeft") setShown((i) => (i === null ? i : (i - 1 + designs.length) % designs.length));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shown, designs.length]);
  if (!designs.length) return null;
  const design = shown === null ? null : designs[shown];
  return (
    <>
      <ul className="m-0 mb-3 flex list-none flex-wrap gap-2 p-0" data-testid="plan-designs" aria-label="Designs">
        {designs.map((d, i) => (
          <li key={d.id} className="relative">
            {onRemove ? (
              <button type="button" onClick={() => onRemove(d.id)} aria-label={`Remove ${d.filename} from the plan`} title="Remove from the plan" className="absolute -right-1.5 -top-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-zk-text text-[12px] leading-none text-zk-surface">×</button>
            ) : null}
            <button type="button" onClick={() => setShown(i)} aria-label={`Open ${d.filename}`} className="block overflow-hidden rounded-lg border border-zk-border bg-zk-surface hover:border-zk-text">
              {/* eslint-disable-next-line @next/next/no-img-element -- attachments are served by our own route */}
              <img src={d.url} alt={d.filename} className="h-20 w-32 object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {design ? (
        <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setShown(null); }}>
          <div role="dialog" aria-modal="true" aria-label={design.filename} className="relative flex max-h-full max-w-5xl flex-col items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- attachments are served by our own route */}
            <img src={design.url} alt={design.filename} className="max-h-[calc(100dvh-6rem)] max-w-full rounded-lg bg-zk-surface object-contain" />
            <div className="flex items-center gap-3 text-[13px] text-white">
              {designs.length > 1 ? <button type="button" aria-label="Previous design" onClick={() => setShown((shown! - 1 + designs.length) % designs.length)} className="h-8 w-8 rounded-full bg-white/15 hover:bg-white/25">←</button> : null}
              <span>{design.filename}{designs.length > 1 ? ` · ${shown! + 1} of ${designs.length}` : ""}</span>
              {designs.length > 1 ? <button type="button" aria-label="Next design" onClick={() => setShown((shown! + 1) % designs.length)} className="h-8 w-8 rounded-full bg-white/15 hover:bg-white/25">→</button> : null}
            </div>
            <button type="button" onClick={() => setShown(null)} aria-label="Close" className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full bg-zk-surface text-zk-text shadow">×</button>
          </div>
        </div>
      ) : null}
    </>
  );
}
