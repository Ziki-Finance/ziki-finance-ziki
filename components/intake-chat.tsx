"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { answerIntakeAction, confirmIntakeAction } from "@/app/actions/intake";
import type { IntakeView } from "@/lib/intake";

/**
 * The follow-up questions on a thin request (#754), as a short chat with Ziki's helper rather than a form: each
 * question, the reporter's answer with a quick "Got it", a bar with how many are answered, then the one sentence to
 * confirm with Yes or Change it. Everyone else sees the conversation read-only.
 */
export function IntakeChat({ ideaId, intake, isReporter }: { ideaId: string; intake: IntakeView; isReporter: boolean }) {
  const router = useRouter();
  const [view, setView] = useState(intake);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [changing, setChanging] = useState(false);
  const [change, setChange] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ intake?: IntakeView; error?: string }>, after?: () => void) => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error || !result.intake) {
        setError(result.error ?? "That wasn't saved. Try again.");
        return;
      }
      setView(result.intake);
      after?.();
      router.refresh();
    });
  };

  const asking = view.state === "asking" || view.state === "answered";
  const percent = view.total ? Math.round((view.answered / view.total) * 100) : 0;

  return (
    <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6" aria-label="Questions from Ziki's helper" data-testid="intake-chat">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">A few quick questions</h2>
        {view.waitingOnYou ? (
          <span className="rounded-full bg-zk-warn-bg px-2 py-0.5 text-[11px] font-bold text-zk-warn-fg">Waiting on you</span>
        ) : null}
      </div>
      {asking ? (
        <div className="mt-3 flex items-center gap-2 text-xs text-zk-muted">
          <span className="h-1.5 w-28 overflow-hidden rounded-full bg-zk-chip" aria-hidden="true">
            <span className="block h-full rounded-full bg-zk-blue" style={{ width: `${percent}%` }} />
          </span>
          <span>{view.answered} of {view.total} answered</span>
        </div>
      ) : null}
      <ol className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
        {view.questions.map((q) => (
          <li key={q.id} className="flex flex-col gap-1.5">
            <p className="m-0 max-w-[85%] self-start rounded-2xl rounded-tl-sm bg-zk-chip px-3 py-2 text-sm text-zk-text">
              <span className="block text-[11px] font-bold text-zk-muted">Ziki&apos;s helper</span>
              {q.question}
            </p>
            {q.answeredAt && !(isReporter && view.state === "asking" && drafts[q.position] !== undefined) ? (
              <div className="flex max-w-[85%] flex-col items-end gap-0.5 self-end">
                <p className="m-0 whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-zk-tint px-3 py-2 text-sm text-zk-text">
                  {q.answer ?? "A screenshot"}{q.byAgent ? <span className="block text-[11px] text-zk-muted">Answered by their agent</span> : null}
                </p>
                <span className="text-[11px] text-zk-ok-fg">Got it</span>
              </div>
            ) : isReporter && asking ? (
              <form
                className="flex max-w-[85%] flex-col items-end gap-1.5 self-end"
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = (drafts[q.position] ?? "").trim();
                  if (!text) return;
                  run(() => answerIntakeAction(ideaId, q.position, text), () => setDrafts((all) => {
                    const next = { ...all };
                    delete next[q.position];
                    return next;
                  }));
                }}
              >
                <textarea
                  value={drafts[q.position] ?? ""}
                  onChange={(event) => setDrafts((all) => ({ ...all, [q.position]: event.target.value }))}
                  rows={2}
                  aria-label={`Your answer: ${q.question}`}
                  placeholder="Your answer, in your own words. A link to a screenshot works too."
                  className="w-72 max-w-full rounded-lg border border-zk-border bg-zk-surface px-2 py-1.5 text-sm text-zk-text focus:border-electric-blue-strong focus:outline-none"
                />
                <button type="submit" disabled={pending || !(drafts[q.position] ?? "").trim()} className="rounded-lg bg-electric-blue-strong px-3 py-1 text-[13px] font-semibold text-white disabled:opacity-50">
                  Send
                </button>
              </form>
            ) : (
              <p className="m-0 self-end text-xs text-zk-muted">Not answered yet.</p>
            )}
          </li>
        ))}
      </ol>
      {view.state === "answered" ? (
        <p className="m-0 mt-4 text-sm text-zk-muted">Thanks! We&apos;re writing it up from your answers; it shows here in a minute.</p>
      ) : null}
      {view.state === "confirming" && view.summary ? (
        <div className="mt-4 flex flex-col gap-2 rounded-xl bg-zk-tint p-3">
          <p className="m-0 text-sm font-semibold text-zk-text">{view.summary} {isReporter ? "Looks right?" : null}</p>
          {isReporter ? (
            changing ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!change.trim()) return;
                  run(() => confirmIntakeAction(ideaId, false, change.trim()), () => {
                    setChanging(false);
                    setChange("");
                  });
                }}
              >
                <textarea value={change} onChange={(event) => setChange(event.target.value)} rows={2} aria-label="What should change" placeholder="What's not right about it?"
                  className="w-full rounded-lg border border-zk-border bg-zk-surface px-2 py-1.5 text-sm text-zk-text focus:border-electric-blue-strong focus:outline-none" />
                <div className="flex gap-2">
                  <button type="submit" disabled={pending || !change.trim()} className="rounded-lg bg-electric-blue-strong px-3 py-1 text-[13px] font-semibold text-white disabled:opacity-50">Send</button>
                  <button type="button" onClick={() => setChanging(false)} className="rounded-lg border border-zk-border px-3 py-1 text-[13px] text-zk-text2">Cancel</button>
                </div>
              </form>
            ) : (
              <div className="flex gap-2">
                <button type="button" disabled={pending} onClick={() => run(() => confirmIntakeAction(ideaId, true))} className="rounded-lg bg-electric-blue-strong px-3 py-1 text-[13px] font-semibold text-white disabled:opacity-50">Yes</button>
                <button type="button" disabled={pending} onClick={() => setChanging(true)} className="rounded-lg border border-zk-border bg-zk-surface px-3 py-1 text-[13px] text-zk-text2">Change it</button>
              </div>
            )
          ) : null}
        </div>
      ) : null}
      {view.state === "confirmed" && view.summary ? <p className="m-0 mt-4 text-sm text-zk-text2">{view.summary} Confirmed.</p> : null}
      {error ? <p role="alert" className="m-0 mt-2 text-xs text-zk-bad-fg">{error}</p> : null}
    </section>
  );
}
