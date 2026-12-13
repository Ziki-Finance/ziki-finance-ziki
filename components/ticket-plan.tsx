"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ReviewRights } from "@/components/design-decision";
import { LocalTime } from "@/components/local-time";
import { ChatBox } from "@/components/chat-box";
import { useChatAttachments } from "@/components/chat-attachments";
import { approvePlanAction, chatWithTicketAction, discardPlanAction, editPlanAction, restorePlanAction } from "@/app/actions/ticket-plan";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { PlanSuggestions, PlanInvite } from "@/components/plan-share";
import { PlanContent, PlanDesigns } from "@/components/plan-designs";
import type { TicketPlanView } from "@/lib/ticket-plan";

/**
 * #1713: the ticket's chat and its plans. The chat, Ziki's one chat widget (components/chat-box.tsx), is the one place
 * to write on a ticket: Ziki posts a message as a comment or makes it the plan (or its next version), with pasted
 * images as its designs.
 * The plan is the Plan tab beside Comments and Activity; its earlier versions are behind the history icon.
 */

type Turn = { role: "user" | "assistant"; text: string; images?: string[] };

/** The ticket's chat, in its own box above the comments. */
export function TicketChat({ bugId, me }: { bugId: string; me: { name: string | null; image: string | null } }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const files = useChatAttachments({ disabled: pending });

  const send = () => {
    const body = text.trim();
    if (!body || pending || files.uploading) return;
    const history = turns.map(({ role, text: said }) => ({ role, text: said }));
    const ids = files.ids;
    const images = files.previews;
    setTurns((previous) => [...previous, { role: "user", text: body, images }]);
    setText("");
    const taken = files.take();
    setError(null);
    start(async () => {
      const result = await chatWithTicketAction(bugId, body, ids, history);
      if ("error" in result) {
        setError(result.error);
        setText(body);
        files.restore(taken);
        setTurns((previous) => previous.slice(0, -1));
        return;
      }
      setTurns((previous) => [...previous, { role: "assistant", text: result.reply }]);
      router.refresh();
    });
  };

  return (
    <section aria-label="Chat with this ticket" className="mb-5 rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-[22px]" data-testid="ticket-chat">
      <ChatBox
        turns={turns.map((turn, index) => ({
          key: index,
          text: turn.text,
          mine: turn.role === "user",
          who: turn.role === "user" ? me : null,
          images: turn.images,
        }))}
        typeNewest
        title="Chat or Comment"
        onClose={() => setTurns([])}
        text={text}
        onTextChange={setText}
        onSend={send}
        pending={pending}
        error={error}
        files={files}
        ariaLabel="Chat with this ticket"
        conversationLabel="Chat with this ticket"
        placeholder="Add a comment, or describe a plan…"
      />
    </section>
  );
}

/**
 * Discarded plans, in the Activity tab (#1713): the whole plan with its versions, who discarded it and when, and
 * Restore, while the ticket has no other plan.
 */
export function DiscardedPlans({ bugId, plans, canTakePart, hasPlan }: { bugId: string; plans: TicketPlanView[]; canTakePart: boolean; hasPlan: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!plans.length) return null;
  const restore = (planId: string) => {
    setError(null);
    start(async () => {
      const result = await restorePlanAction(bugId, planId);
      if ("error" in result) setError(result.error);
      router.refresh();
    });
  };
  return (
    <ul className="m-0 mb-4 flex list-none flex-col gap-2 p-0" data-testid="discarded-plans">
      {plans.map((plan) => (
        <li key={plan.id} className="rounded-xl border border-zk-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-[13px] text-zk-text2">
              <span className="font-semibold text-zk-text">Plan discarded</span>
              {plan.discarded ? <> by {plan.discarded.by} · <LocalTime date={plan.discarded.at} /></> : null}
              {plan.versions.length > 1 ? <> · {plan.versions.length} versions</> : null}
            </p>
            {canTakePart ? (
              <button type="button" disabled={pending || hasPlan} title={hasPlan ? "The ticket has a plan: discard it to restore this one." : undefined} onClick={() => restore(plan.id)} className="h-7 rounded-full border border-zk-border px-3 text-[12.5px] font-semibold text-zk-text hover:bg-zk-chip disabled:opacity-50">
                Restore
              </button>
            ) : null}
          </div>
          <details className="mt-1">
            <summary className="cursor-pointer text-[12.5px] text-zk-accent">Show the plan</summary>
            <PlanContent body={plan.body} designs={plan.designs} suggestions={plan.suggestions} version={plan.version} />
          </details>
        </li>
      ))}
      {error ? <li role="alert" className="text-[13px] text-zk-bad-fg">{error}</li> : null}
    </ul>
  );
}

/** The Plan tab: the ticket's plan as it is. Its earlier versions are behind the history icon. */
export function TicketPlans({ bugId, plan, currentUserId, canTakePart, rights }: { bugId: string; plan: TicketPlanView; currentUserId: string; canTakePart: boolean; rights?: ReviewRights }) {
  return (
    <div data-testid="ticket-plans">
      {/* Keyed by plan and version, so a new version or another plan shows fresh, not still open in the editor. */}
      <PlanCard rights={rights} key={`${plan.id}:${plan.version}`} bugId={bugId} plan={plan} currentUserId={currentUserId} canTakePart={canTakePart} />
    </div>
  );
}

/** The history icon: the plan's versions, newest first, in a popup. They never change. */
function PlanHistory({ versions, suggestions, target, setTarget }: Pick<TicketPlanView, "versions" | "suggestions"> & {
  target: number | "all" | null;
  setTarget: (version: number | "all" | null) => void;
}) {
  const open = target !== null;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setTarget(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, setTarget]);
  if (versions.length < 2) return null;
  return (
    <>
      <button type="button" onClick={() => setTarget("all")} aria-label={`History: ${versions.length} versions`} title="History" data-testid="plan-history" className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-zk-text2 hover:bg-zk-chip">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></svg>
        {versions.length}
      </button>
      {open ? (
        <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setTarget(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="plan-history-title" className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col rounded-panel bg-zk-surface p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="plan-history-title" className="m-0 text-[16px] font-bold text-zk-text">Plan history</h2>
              <button type="button" onClick={() => setTarget(null)} aria-label="Close" className="inline-flex h-7 w-7 items-center justify-center rounded-full text-zk-muted hover:bg-zk-chip hover:text-zk-text">×</button>
            </div>
            <ol className="m-0 flex list-none flex-col gap-2 overflow-y-auto p-0">
              {versions.map((version, index) => target === "all" || target === version.number ? (
                <li key={version.number} className="rounded-xl border border-zk-border px-4 py-3">
                  <details open={target === version.number}>
                    <summary className="cursor-pointer text-[13px] text-zk-text2">
                      <span className="font-semibold text-zk-text">Version {version.number}</span>
                      {index === 0 ? " (current)" : ""} · by <span className="font-semibold text-zk-text">{version.agentName ?? version.authorName}</span>
                      {version.agentName ? ` for ${version.authorName}` : ""} · <LocalTime date={version.createdAt} />
                    </summary>
                    <div className="mt-2">
                      <PlanContent body={version.body} designs={version.designs} suggestions={suggestions} version={version.number} />
                    </div>
                  </details>
                </li>
              ) : null)}
            </ol>
          </div>
        </div>
      ) : null}
    </>
  );
}

function PlanCard({ bugId, plan, currentUserId, canTakePart, rights }: { bugId: string; plan: TicketPlanView; currentUserId: string; canTakePart: boolean; rights?: ReviewRights }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(plan.body);
  /** Designs to take off in the version being edited. */
  const [history, setHistory] = useState<number | "all" | null>(null);
  const [removing, setRemoving] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const approvedDesign = Boolean(plan.designReview && ["approved", "waived"].includes(plan.designReview.step));
  const approvedByMe = plan.approvals.some((a) => a.userId === currentUserId);
  const discard = async () => {
    // The whole plan goes, every version with it: its history is kept, in Activity, where it can be restored.
    const ok = await confirm({
      title: "Discard the plan?",
      body: plan.version > 1
        ? `The whole plan leaves the Plan tab, all ${plan.version} versions with it. It stays in Activity, where it can be restored.`
        : "The plan leaves the Plan tab. It stays in Activity, where it can be restored.",
      confirmLabel: "Discard plan",
      tone: "danger",
    });
    if (ok) run(() => discardPlanAction(bugId, plan.id), () => setEditing(false));
  };
  const startEditing = () => { setDraft(plan.body); setRemoving([]); setEditing(true); };

  const run = (action: () => Promise<{ ok: true } | { error: string }>, after?: () => void) => {
    setError(null);
    start(async () => {
      const result = await action();
      if ("error" in result) setError(result.error);
      else after?.();
      router.refresh();
    });
  };

  return (
    <>
      <article className="rounded-panel border border-zk-border bg-zk-bg p-4" data-testid="ticket-plan">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-[12.5px] text-zk-muted">
            {plan.version > 1 ? <><span className="font-semibold text-zk-text">Version {plan.version}</span> · by</> : "By"}{" "}
            <span className="font-semibold text-zk-text">{plan.agentName ?? plan.authorName}</span>
            {plan.agentName ? ` for ${plan.authorName}` : ""} · <LocalTime date={plan.updatedAt} />
          </p>
          <span className="flex items-center gap-1">
            <PlanHistory target={history} setTarget={setHistory} versions={plan.versions} suggestions={plan.suggestions} />
          </span>
        </div>

        {editing ? (
          <div className="space-y-2">
            <PlanDesigns designs={plan.designs.filter((d) => !removing.includes(d.id))} version={plan.version} suggestions={plan.suggestions} onRemove={id => setRemoving(list => [...list, id])} />
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={14} aria-label="Plan" className="w-full rounded-xl border border-zk-border bg-zk-surface p-3 font-mono text-[13px] text-zk-text" />
            <div className="flex items-center justify-end gap-2">
              {!plan.designReview ? <button type="button" onClick={discard} disabled={pending} className="mr-auto h-8 rounded-full px-3.5 text-[13px] font-semibold text-zk-bad-fg hover:bg-zk-bad-bg disabled:opacity-50">
                Discard plan
              </button> : null}
              <button type="button" onClick={() => setEditing(false)} className="h-8 rounded-full px-3.5 text-[13px] font-semibold text-zk-text2 hover:bg-zk-chip">Cancel</button>
              <button type="button" disabled={pending || !draft.trim()} onClick={() => run(() => editPlanAction(bugId, plan.id, draft, removing), () => setEditing(false))} className="h-8 rounded-full bg-zk-text px-3.5 text-[13px] font-semibold text-zk-surface disabled:opacity-50">
                {pending ? "Saving…" : plan.version ? `Save as version ${plan.version + 1}` : "Save plan"}
              </button>
            </div>
          </div>
        ) : (
          <PlanContent key={plan.version} current body={plan.body} designs={plan.designs} version={plan.version} suggestions={plan.suggestions}
            versions={plan.versions.map(v => ({ number: v.number, designs: v.designs }))}
            decision={plan.designReview && rights ? { bugId, review: plan.designReview, rights } : undefined}
            review={canTakePart && !approvedDesign ? { bugId, planId: plan.id } : undefined} />
        )}

        {/* At the bottom: approve with a thumbs up (anyone who can take part, the plan's author too), Edit, and Invite. */}
        <div className="mt-4 flex items-center gap-2 border-t border-zk-border pt-3">
          {!plan.designReview ? <button
            type="button"
            disabled={pending || !canTakePart}
            onClick={() => run(() => approvePlanAction(bugId, plan.id, !approvedByMe))}
            aria-pressed={approvedByMe}
            aria-label={approvedByMe ? "Withdraw your approval of this plan" : "Approve this plan"}
            title={plan.approvals.length ? `Approved by ${plan.approvals.map((a) => a.name).join(", ")}` : "Approve this plan"}
            data-testid="plan-approve"
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold tabular-nums transition disabled:cursor-default ${approvedByMe
              ? "border-emerald-600 bg-emerald-50 text-emerald-700"
              : "border-zk-border text-zk-text2 hover:bg-zk-chip"}`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill={approvedByMe ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
            </svg>
            {plan.approvals.length}
          </button> : null}
          {!plan.designReview && plan.approvals.length ? (
            <span className="text-[12.5px] text-zk-muted">{plan.approvals.map((a) => a.name).join(", ")}</span>
          ) : null}
          <span className="ml-auto flex items-center gap-2">
            {plan.isPublic ? <span className="text-[12px] text-zk-muted">Public link</span> : null}
            {canTakePart && !editing && !approvedDesign ? (
              <button type="button" onClick={startEditing} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-zk-border px-3 text-[13px] font-semibold text-zk-text2 hover:bg-zk-chip" data-testid="plan-edit">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                Edit
              </button>
            ) : null}
            <PlanInvite bugId={bugId} planId={plan.id} shareToken={plan.shareToken} isPublic={plan.isPublic} canTakePart={canTakePart} />
          </span>
        </div>
        {error ? <p role="alert" className="m-0 mt-2 text-[13px] text-zk-bad-fg">{error}</p> : null}
      </article>
      <PlanSuggestions version={plan.version} designThreads={plan.designThreads} showHistory={setHistory}
        bugId={bugId} planId={plan.id} suggestions={plan.suggestions}
        screens={plan.versions.map(v => ({ number: v.number, designs: v.designs }))}
        decision={plan.designReview && rights ? { bugId, review: plan.designReview, rights } : undefined}
        review={canTakePart && !approvedDesign ? { bugId, planId: plan.id } : undefined}
        canTakePart={canTakePart && !approvedDesign} canFold={!plan.designReview} />
    </>
  );
}
