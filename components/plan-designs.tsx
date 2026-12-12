"use client";

import { useId, useRef, useState, useTransition, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { addPlanSuggestionAction, foldPlanSuggestionAction, sharedPlanSuggestionAction } from "@/app/actions/ticket-plan";
import { ApprovalButton } from "@/components/approval-card";
import { useDesignDecision, type Decision } from "@/components/design-decision";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { LocalTime } from "@/components/local-time";
import { RichText } from "@/components/rich-text";
import { MAX_DESIGN_ARROWS, type DesignArrow } from "@/lib/plan-design";
import type { PlanDesign, PlanSuggestion } from "@/lib/ticket-plan";
import { FIELD_CONTROL, GHOST_ACTION, PRIMARY_ACTION, SECONDARY_ACTION } from "@/lib/ui-style";

type Review = { bugId: string; planId: string } | { token: string; asGuest: boolean };
type Props = {
  designs: PlanDesign[];
  suggestions: PlanSuggestion[];
  version: number;
  review?: Review;
  decision?: Decision;
  current?: boolean;
  onRemove?: (id: string) => void;
};

type Draft = { text: string; arrows: DesignArrow[] };
const emptyDraft: Draft = { text: "", arrows: [] };

/** Keep the opening summary ahead of the mockups. Leave unstructured plans intact. */
export function PlanContent({ body, ...props }: Props & { body: string }) {
  const split = props.designs.length ? body.search(/\n(?=#{1,4} +\S|\*\*(?:Approach|Steps|Details)\b)/i) : -1;
  return (
    <>
      <RichText content={split > 0 ? body.slice(0, split) : body} className="!mt-0 text-[14.5px]" />
      <PlanDesigns {...props} />
      {split > 0 ? <RichText content={body.slice(split).trimStart()} className="!mt-0 text-[14.5px]" /> : null}
    </>
  );
}

function position(event: PointerEvent<SVGSVGElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  const fraction = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
  return { x2: fraction((event.clientX - rect.left) / rect.width), y2: fraction((event.clientY - rect.top) / rect.height) };
}

function Drawing({ notes, draft, onDraw, focus }: {
  notes: PlanSuggestion[]; draft: DesignArrow[]; onDraw?: (arrow: DesignArrow) => void; focus: string | null;
}) {
  const id = useId();
  const [drag, setDrag] = useState<(DesignArrow & { pointer: number }) | null>(null);
  const percent = (v: number) => v * 100 + "%";
  const arrow = (a: DesignArrow, label: number, pending: boolean, key: number) => (
    <g key={key} className={pending ? "text-zk-blue" : "text-zk-bad-fg"}>
      <line x1={percent(a.x1)} y1={percent(a.y1)} x2={percent(a.x2)} y2={percent(a.y2)}
        stroke="currentColor" strokeWidth="3" strokeLinecap="round" markerEnd={"url(#" + id + (pending ? "-draft" : "-saved") + ")"} />
      <circle cx={percent(a.x1)} cy={percent(a.y1)} r="11" fill="currentColor" stroke="white" strokeWidth="2" />
      <text x={percent(a.x1)} y={percent(a.y1)} textAnchor="middle" dy=".35em" fontSize="12" fontWeight="bold" fill="white">{label}</text>
    </g>
  );
  return (
    <svg aria-hidden="true" className={"absolute inset-0 h-full w-full select-none " + (onDraw ? "touch-none cursor-crosshair" : "pointer-events-none")}
      onPointerDown={(e) => {
        if (!onDraw || e.button !== 0 || !e.isPrimary || drag) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const point = position(e);
        setDrag({ pointer: e.pointerId, x1: point.x2, y1: point.y2, ...point });
      }}
      onPointerMove={(e) => { if (drag && drag.pointer === e.pointerId) setDrag({ ...drag, ...position(e) }); }}
      onPointerUp={(e) => {
        if (!drag || drag.pointer !== e.pointerId) return;
        const { x1, y1 } = drag;
        const { x2, y2 } = position(e);
        const { width, height } = e.currentTarget.getBoundingClientRect();
        if (Math.hypot((x2 - x1) * width, (y2 - y1) * height) >= 8) onDraw?.({ x1, y1, x2, y2 });
        setDrag(null);
      }}
      onLostPointerCapture={() => setDrag(null)} onPointerCancel={() => setDrag(null)}>
      <defs>
        {["saved", "draft"].map(mode => (
          <marker key={mode} id={id + "-" + mode} className={mode === "saved" ? "text-zk-bad-fg" : "text-zk-blue"} markerUnits="userSpaceOnUse"
            markerWidth="18" markerHeight="18" refX="15" refY="9" orient="auto">
            <path d="M1 1L17 9L1 17L5 9Z" fill="currentColor" />
          </marker>
        ))}
      </defs>
      <g style={{ filter: "drop-shadow(0 1px 1px white) drop-shadow(0 0 1px white)" }}>
        {notes.map((n, i) => <g key={n.id} opacity={!focus || focus === n.id ? 1 : 0.14}>
          {n.design?.arrows.map((a, j) => arrow(a, i + 1, false, j))}
        </g>)}
        {draft.map((a, i) => arrow(a, notes.length + 1, true, i))}
        {drag && arrow(drag, notes.length + 1, true, draft.length)}
      </g>
    </svg>
  );
}

export function PlanDesigns({ designs, suggestions, version, review, decision, current, onRemove }: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState("");
  const [focused, setFocused] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [name, setName] = useState("");
  const [drawing, setDrawing] = useState(true);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [posting, start] = useTransition();
  const confirm = useConfirm();
  const [requesting, setRequesting] = useState(false);
  const [changes, setChanges] = useState("");
  const { busy, error: decisionError, submit, clearError } = useDesignDecision();
  const pending = posting || busy;
  const [expanded, setExpanded] = useState(false);
  if (!designs.length) return null;
  const index = Math.max(0, designs.findIndex(d => d.id === selected));
  const design = designs[index];
  const canDecide = decision && decision.rights.allowed && !decision.review.changes;
  const canApprove = (id: string) => decision && canDecide && decision.review.step !== "requested" && !decision.rights.voted && !decision.review.waived
    && (!decision.review.selectedAttachmentId || decision.review.selectedAttachmentId === id);
  const close = () => dialog.current?.close();
  async function approve(option: PlanDesign) {
    if (!decision || pending || !canApprove(option.id)) return;
    if (!expanded && !await confirm({
      title: "Approve this design and plan?",
      body: "The agent will build “" + option.filename.replace(/\.[^.]+$/, "") + "” once the ticket has enough approvals.",
      confirmLabel: "Approve",
    })) return;
    submit({ bugId: decision.bugId, versionId: decision.review.versionId, action: "approve", option: option.id }, close);
  }
  function requestChanges() {
    if (!decision || !canDecide || pending || !changes.trim()) return;
    submit({ bugId: decision.bugId, versionId: decision.review.versionId, action: "changes", note: changes }, () => {
      setChanges("");
      close();
    });
  }
  const notes = suggestions.filter(s => s.design?.attachmentId === design.id && s.design.version <= version);
  const draft = drafts[design.id] ?? emptyDraft;
  const update = (patch: Partial<Draft>) => {
    setSent(false);
    setDrafts(prev => ({ ...prev, [design.id]: { ...(prev[design.id] ?? emptyDraft), ...patch } }));
  };
  const guest = review && "token" in review && review.asGuest;
  const choose = (i: number) => {
    clearError();
    setSelected(designs[(i + designs.length) % designs.length].id);
    setFocused(null);
    setError("");
    setSent(false);
  };
  const open = (i: number) => {
    choose(i);
    setRequesting(false);
    setExpanded(true);
    dialog.current?.showModal();
  };
  const run = (action: () => Promise<{ ok: true } | { error: string }>, posted = false) => {
    setError("");
    start(async () => {
      try {
        const result = await action();
        if ("error" in result) return setError(result.error);
        if (posted) {
          update(emptyDraft);
          setFocused(null);
          setSent(true);
        }
        router.refresh();
      } catch {
        setError("Could not save your feedback. Your draft is still here.");
      }
    });
  };
  const post = () => {
    if (!review || !draft.text.trim() || pending) return;
    const target = { attachmentId: design.id, version, arrows: draft.arrows };
    run(() => "token" in review
      ? sharedPlanSuggestionAction(review.token, draft.text, name, target)
      : addPlanSuggestionAction(review.bugId, review.planId, draft.text, target), true);
  };
  const nav = designs.length > 1 ? (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-zk-muted">
      <button type="button" className={GHOST_ACTION + " !px-2"} aria-label="Previous design" onClick={() => choose(index - 1)} disabled={pending}>←</button>
      {index + 1} / {designs.length}
      <button type="button" className={GHOST_ACTION + " !px-2"} aria-label="Next design" onClick={() => choose(index + 1)} disabled={pending}>→</button>
    </span>
  ) : null;
  const thread = expanded && (
    <div className="flex min-w-0 flex-col gap-3 text-sm text-zk-text">
      <h4 className="m-0 text-sm font-semibold">Comments ({notes.length})</h4>
      {notes.length ? (
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {notes.map((n, i) => (
            <li key={n.id} className="flex items-start gap-2">
              {n.design?.arrows.length ? (
                <button type="button" aria-label={"Show arrows for comment " + (i + 1)} aria-pressed={focused === n.id}
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zk-bad-fg text-xs font-bold text-white aria-pressed:ring-2 aria-pressed:ring-zk-blue"
                  onClick={() => setFocused(focused === n.id ? null : n.id)}>{i + 1}</button>
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="m-0 text-xs text-zk-muted"><strong className="text-zk-text">{n.by}</strong>
                  {n.from === "guest" ? " (guest)" : ""} · <LocalTime date={n.at} />
                  {n.design?.version !== version ? " · v" + n.design?.version : ""}
                </p>
                <p className="m-0 mt-1 whitespace-pre-wrap wrap-anywhere">{n.body}</p>
                {n.folded ? <small className="text-zk-muted">Folded into plan</small> : !decision && review && "bugId" in review ? (
                  <button type="button" disabled={pending} className="mt-1 text-xs font-semibold text-zk-accent hover:underline"
                    onClick={() => run(() => foldPlanSuggestionAction(review.bugId, review.planId, n.id))}>Fold into plan</button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {review && !requesting ? (
        <div className="flex flex-col gap-2">
          {guest ? <input className={FIELD_CONTROL + " h-9"} aria-label="Name for design comments" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} maxLength={60} /> : null}
          <textarea aria-label="Comment on this design" className={FIELD_CONTROL + " resize-y py-2"} rows={3}
            placeholder={draft.arrows.length ? "What should change here?" : "Comment on this design…"}
            maxLength={4000} disabled={pending} value={draft.text} onChange={e => update({ text: e.target.value })} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {sent ? <span role="status" className="text-xs font-medium text-zk-ok-fg">Comment posted</span> : null}
            <button type="button" onClick={post} className={PRIMARY_ACTION + " ml-auto"} disabled={pending || !draft.text.trim() || (guest && !name.trim())}>
              {pending ? "Saving…" : "Post comment"}
            </button>
          </div>
          {error ? <p role="alert" className="m-0 text-zk-bad-fg">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <section id={current ? "designs" : undefined} aria-label="Proposed design" data-testid="plan-designs" className="my-5 min-w-0 scroll-mt-24">
      <h3 className="m-0 mb-3 text-base font-bold text-zk-text">Proposed design</h3>
      <div className="flex flex-wrap gap-3">
        {designs.map((d, i) => (
          <div key={d.id} className="min-w-0 w-[calc(50%_-_0.375rem)] max-w-48">
            <button type="button" aria-label={"Open " + d.filename} aria-haspopup="dialog"
              onClick={() => open(i)} disabled={pending}
              className="group block w-full cursor-zoom-in rounded-control text-left focus-visible:ring-2 focus-visible:ring-zk-blue">
              {/* eslint-disable-next-line @next/next/no-img-element -- authorised attachment */}
              <img src={d.url} alt="" loading="lazy"
                className="block aspect-[4/3] w-full rounded-control border border-zk-border bg-zk-surface object-contain shadow-sm transition-colors group-hover:border-zk-blue" />
              <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-zk-text2 group-hover:text-zk-accent">
                <span className="truncate">{d.filename.replace(/\.(?:png|jpe?g|gif|webp|avif)$/i, "") || d.filename}</span>
                <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 shrink-0 text-zk-muted" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 2h4v4m0-4L9 7M6 14H2v-4m0 4 5-5" />
                </svg>
              </span>
            </button>
            {canApprove(d.id) ? (
              <ApprovalButton disabled={pending} onClick={() => approve(d)}
                aria-label={"Approve " + d.filename.replace(/\.[^.]+$/, "")}
                className="mt-2" />
            ) : null}
          </div>
        ))}
      </div>
      {!expanded && decisionError ? <p role="alert" className="mt-2 text-sm text-zk-bad-fg">{decisionError}</p> : null}
      <dialog ref={dialog} aria-label="Review proposed design"
        className="fixed inset-0 m-auto max-h-[96dvh] w-[96vw] max-w-screen-2xl overflow-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-xl backdrop:bg-black/65"
        onClose={() => { setExpanded(false); setFocused(null); }}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || pending) return;
          if (e.key === "ArrowRight") choose(index + 1);
          if (e.key === "ArrowLeft") choose(index - 1);
        }}>
        {expanded ? (
          <>
            <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-zk-border bg-zk-surface px-3 py-2 sm:px-5">
              <strong className="min-w-0 flex-1 truncate text-sm">{design.filename}</strong>
              {nav}
              <button type="button" aria-label="Close design" className={GHOST_ACTION + " !px-3 !text-xl"} onClick={() => dialog.current?.close()}>×</button>
            </header>
            <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_21rem]">
              <div className="flex min-w-0 flex-col bg-zk-bg p-3 sm:p-5">
                {review && !requesting ? (
                  <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-zk-text2">
                    <button type="button" aria-pressed={drawing} disabled={pending} onClick={() => setDrawing(!drawing)}
                      className={SECONDARY_ACTION + " aria-pressed:border-zk-blue aria-pressed:!bg-zk-tint aria-pressed:!text-zk-accent"}>↗ Draw arrows</button>
                    {draft.arrows.length ? <button type="button" className={GHOST_ACTION} disabled={pending}
                      onClick={() => update({ arrows: draft.arrows.slice(0, -1) })}>Undo</button> : null}
                    {draft.arrows.length >= MAX_DESIGN_ARROWS ? "Post this comment to add more arrows." : drawing ? "Drag on the image, then add a comment." : "Select Draw arrows to mark the image."}
                  </div>
                ) : null}
                <div className="flex flex-1 items-center justify-center">
                  <div className="relative max-w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element -- authorised attachment */}
                    <img src={design.url} alt={design.filename} draggable={false} className="block max-h-[65dvh] max-w-full select-none rounded-control shadow-sm lg:max-h-[73dvh]" />
                    <Drawing key={design.id} notes={notes} draft={draft.arrows} focus={focused}
                      onDraw={review && !requesting && drawing && !pending && draft.arrows.length < MAX_DESIGN_ARROWS
                        ? arrow => { setFocused(null); update({ arrows: [...draft.arrows, arrow] }); } : undefined} />
                  </div>
                </div>
              </div>
              <aside className="min-w-0 overflow-y-auto border-zk-border p-4 lg:max-h-[84dvh] lg:border-l">
                {decision && canDecide ? (
                  <div className="mb-4 flex flex-col gap-3 border-b border-zk-border pb-4 text-sm">
                    {requesting ? (
                      <>
                        <label className="font-semibold">What should change in the designs?
                          <textarea rows={3} maxLength={2000} className={FIELD_CONTROL + " mt-2 py-2 font-normal"}
                            placeholder="Describe what the next options should address." value={changes} onChange={e => setChanges(e.target.value)} />
                        </label>
                        <p className="m-0 text-xs text-zk-muted">The agent will revise the designs. Your request will appear in the discussion below the plan.</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={pending || !changes.trim()} className={PRIMARY_ACTION} onClick={requestChanges}>Send feedback</button>
                          <button type="button" disabled={pending} className={SECONDARY_ACTION} onClick={() => { clearError(); setRequesting(false); }}>Cancel</button>
                        </div>
                      </>
                    ) : (
                      <>
                        {canApprove(design.id) ? (
                          <p className="m-0 text-zk-text2">Approve this option and the plan for the agent to build.</p>
                        ) : decision.review.selectedAttachmentId && decision.review.selectedAttachmentId !== design.id ? (
                          <p className="m-0 text-zk-text2">Another option has a vote. Review that option or request changes.</p>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          {canApprove(design.id) ? <ApprovalButton disabled={pending} onClick={() => approve(design)}>Approve design and plan</ApprovalButton> : null}
                          <button type="button" disabled={pending} className={SECONDARY_ACTION + " h-8! px-3! text-xs!"} onClick={() => { clearError(); setRequesting(true); }}>Request design changes</button>
                        </div>
                      </>
                    )}
                    {decisionError ? <p role="alert" className="m-0 text-zk-bad-fg">{decisionError}</p> : null}
                  </div>
                ) : null}
                {thread}
                {onRemove ? (
                  <button type="button" className={GHOST_ACTION + " mt-4 text-zk-bad-fg"}
                    onClick={() => { dialog.current?.close(); onRemove(design.id); }}>Remove design from plan</button>
                ) : null}
              </aside>
            </div>
          </>
        ) : null}
      </dialog>
    </section>
  );
}
