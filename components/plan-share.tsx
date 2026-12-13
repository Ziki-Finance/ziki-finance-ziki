"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LocalTime } from "@/components/local-time";
import { BASE_PATH } from "@/lib/base-path";
import { addPlanSuggestionAction, approveSharedPlanAction, foldPlanSuggestionAction, setPlanPublicAction, sharedPlanSuggestionAction } from "@/app/actions/ticket-plan";
import { designDiscussions, replacementFor } from "@/lib/plan-design";
import { DesignResponses, PlanDesigns, type Review } from "@/components/plan-designs";
import type { Decision } from "@/components/design-decision";
import type { DesignThread, PlanDesign, PlanSuggestion } from "@/lib/ticket-plan";

/**
 * #1713: a plan's link and its edit suggestions. Invite opens the plan's link (an unguessable UUID), private by default;
 * made public, anyone with it can read the plan and suggest edits without joining. Agents suggest edits through the
 * API. Suggestions are apart from the ticket's suggestions, and are folded into the plan by
 * people on the ticket, the agent holding it, or a manager agent.
 */

type DiscussionProps = {
  suggestions: PlanSuggestion[];
  screens: { number: number; designs: PlanDesign[] }[];
  review?: Review;
  decision?: Decision;
  designThreads?: Record<string, DesignThread>;
  version: number;
  showHistory?: (version: number) => void;
};

function DesignReply({ reply, version, showHistory }: Pick<DiscussionProps, "version" | "showHistory"> & {
  reply: NonNullable<DesignThread["reply"]>;
}) {
  const linkStyle = "font-semibold text-zk-accent hover:underline";
  return (
    <div className="mt-3 ml-2 border-l-2 border-zk-border pl-3 text-[13px]">
      <p className="m-0 text-xs text-zk-muted">
        <strong className="font-semibold text-zk-text">{reply.by}</strong> · <LocalTime date={reply.at} />
      </p>
      <p className="m-0 mt-1">
        Designs resubmitted.{" "}
        {reply.version === version ? (
          <a className={linkStyle} href="#designs">View revised designs (v{reply.version})</a>
        ) : showHistory ? (
          <button type="button" className={linkStyle} onClick={() => showHistory(reply.version)}>View revised designs (v{reply.version})</button>
        ) : <>Version {reply.version}</>}
      </p>
    </div>
  );
}

/** The plan's edit suggestions, oldest first; `onFold` adds Fold into plan to the ones not folded yet. */
export function PlanSuggestionList({ suggestions, screens, review, decision, designThreads, version, showHistory, onFold, pending = false }: DiscussionProps & { onFold?: (id: string) => void; pending?: boolean }) {
  const [preview, setPreview] = useState<{ attachmentId: string; version: number; note?: PlanSuggestion } | null>(null);
  const latest = screens.find(v => v.number === version);
  const clicked = screens.find(v => v.number === preview?.version);
  const base = latest?.designs.length ? latest : clicked;
  const router = useRouter();
  const waiting = suggestions.some(s => s.thinking);
  useEffect(() => {
    if (!waiting) return;
    const interval = setInterval(() => router.refresh(), 2200);
    return () => clearInterval(interval);
  }, [router, waiting]);
  if (!suggestions.length) return <p className="m-0 mb-3 text-[13px] text-zk-muted">No comments yet.</p>;
  const canReact = Boolean(review && !("token" in review && review.asGuest));
  const openNote = (note: PlanSuggestion) => {
    if (note.design) setPreview({ note, version: note.design.version, attachmentId: note.design.attachmentId });
  };
  return <>
    {preview && base && <PlanDesigns key={preview.attachmentId + preview.version} designs={base.designs}
      suggestions={suggestions} version={base.number} versions={screens}
      review={base === latest ? review : undefined} decision={base === latest ? decision : undefined}
      preview={{ ...preview, close: () => setPreview(null) }} />}
    <ul className="m-0 mb-3 flex list-none flex-col gap-3 p-0" data-testid="plan-suggestions">
      {designDiscussions(suggestions).map(group => {
        const first = group[0];
        const target = first.design;
        const old = target && target.version !== version;
        const image = target && screens.find(v => v.number === target.version)?.designs.find(d => d.id === target.attachmentId);
        const replacement = image && latest && replacementFor(image, latest.designs);
        const title = (d: PlanDesign) => d.filename.replace(/\.[^.]+$/, "");
        const comments = group.map((note, i) => {
          const thread = designThreads?.[note.id];
          return <div key={note.id} className={(i || old ? "mt-3 border-l-2 border-zk-border pl-3 " : "") + "min-w-0 wrap-anywhere"}>
            {thread && <p className="m-0 mb-1 text-xs font-semibold">Design changes requested · v{thread.version}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zk-muted">
              <span><strong className="text-zk-text">{note.by}</strong>
                {note.from === "agent" ? " · Agent" : note.from === "guest" ? " · Guest" : ""} · <LocalTime date={note.at} />
                {note.folded ? <> · folded into the plan by {note.folded.by}</> : null}
              </span>
              {onFold && !old && !note.folded && note.from !== "ziki" && <button type="button" disabled={pending}
                onClick={() => onFold(note.id)} className="h-7 rounded-full border border-zk-border px-3 font-semibold text-zk-text hover:bg-zk-chip">Fold into plan</button>}
            </div>
            {image ? <button type="button" className="mt-1 block w-full text-left text-sm whitespace-pre-wrap hover:text-zk-accent" onClick={() => openNote(note)}>{note.body}</button>
              : <p className="m-0 mt-1 text-sm whitespace-pre-wrap">{note.body}</p>}
            <DesignResponses note={note} enabled={canReact && !old} />
            {thread?.reply && <DesignReply reply={thread.reply} version={version} showHistory={showHistory} />}
          </div>;
        });
        return <li key={first.id} className="flex items-start gap-3 rounded-xl border border-zk-border px-3.5 py-3">
          {image && target && <button type="button" className="w-16 shrink-0 cursor-zoom-in sm:w-20"
            onClick={() => openNote(first)} aria-label={"Show comment on " + image.filename + ", version " + target.version}>
            {/* eslint-disable-next-line @next/next/no-img-element -- authorised attachment */}
            <img alt="" src={image.url} loading="lazy" className="aspect-[4/3] w-full rounded-control border border-zk-border object-contain" />
          </button>}
          <div className="min-w-0 flex-1">
            {target && image && <p className="m-0 mb-1 text-xs font-semibold text-zk-text">{title(image)} · v{target.version}</p>}
            {old ? <>
              <div className="text-xs text-zk-muted">Old design{latest?.designs.length ? <>, replaced with{" "}
                <button type="button" className="font-semibold text-zk-accent hover:underline"
                  onClick={() => setPreview({ version, attachmentId: (replacement ?? latest.designs[0]).id })}>
                  {replacement ? title(replacement) : "revised designs (v" + version + ")"}
                </button></> : null}
              </div>
              <details className="mt-2"><summary className="cursor-pointer text-xs font-medium text-zk-text2">
                {group.length} {group.length === 1 ? "reply" : "replies"}
              </summary>{comments}</details>
            </> : comments}
          </div>
        </li>;
      })}
    </ul>
  </>;
}

/** The plan's edit suggestions on the ticket page: read, fold into the plan, and add one. */
export function PlanSuggestions({ bugId, planId, suggestions, canTakePart, canFold, ...discussion }: DiscussionProps & { bugId: string; planId: string; canTakePart: boolean; canFold: boolean }) {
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
  if (!canTakePart && !suggestions.length) return null;
  return (
    <details className="mt-5 border-t border-zk-border pt-4" open={suggestions.length > 0}>
      <summary className="cursor-pointer text-sm font-semibold text-zk-text">
        Discussion ({suggestions.length})
      </summary>
      <div className="mt-3">
        <PlanSuggestionList {...discussion} suggestions={suggestions} pending={pending} onFold={canTakePart && canFold ? (id) => run(() => foldPlanSuggestionAction(bugId, planId, id)) : undefined} />
        {canTakePart ? (
          <div className="flex items-end gap-2">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Suggest an edit to this plan" placeholder="Suggest an edit to this plan…" className="min-h-10 min-w-0 flex-1 resize-y rounded-control border border-zk-border bg-zk-surface px-3 py-2 text-[13.5px] text-zk-text" />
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
export function SharedPlanSuggestionForm({ token, asGuest, approvedByMe = false, ticketReview = false }: { ticketReview?: boolean; token: string; asGuest: boolean; approvedByMe?: boolean }) {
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
        {ticketReview ? <span className="text-xs text-zk-muted">Design decisions are made on the ticket.</span> : approved ? (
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
