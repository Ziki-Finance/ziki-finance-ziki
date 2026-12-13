"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { approveTicketsAction, type SkippedTicket } from "@/app/actions/approve-tickets";
import { IssueActionsMenu } from "@/components/issue-actions-menu";
import { Button } from "@/components/ui/button";
import { APPROVE_AT_ONCE, type ApprovableTicket, type ApprovalSection } from "@/lib/approvable-tickets";
import { formatIssueNumber } from "@/lib/issue-number";

const count = (n: number) => `${n} ticket${n === 1 ? "" : "s"}`;
const ITEM = "flex w-full cursor-pointer flex-col items-start rounded-xl px-3 py-2 text-left text-[13px] font-semibold text-zk-text hover:bg-zk-chip disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-electric-blue";

/** The ⋯ at the far right of a Work Feed section's bar (#1737): approve all of it, or choose tickets. */
export function ApproveMenu({ title, total, shown, onAll, onSelect }: {
  title: string;
  /** How many tickets may be approved, those beyond this page included. */
  total: number;
  /** How many of them are on this page, to choose from. */
  shown: number;
  onAll: () => void;
  onSelect: () => void;
}) {
  return (
    <div className="-my-1 shrink-0">
      <IssueActionsMenu plain label={`${title} actions`}>
        {(close) => (
          <>
            <button type="button" disabled={total === 0} onClick={() => { close(); onAll(); }} className={ITEM}>
              Approve all ({total})
              {total === 0 ? <span className="text-[12px] font-normal text-zk-muted">Nothing here waits for your approval.</span> : null}
            </button>
            <button type="button" disabled={shown === 0} onClick={() => { close(); onSelect(); }} className={ITEM}>
              Select tickets
              {total > 0 && shown === 0 ? <span className="text-[12px] font-normal text-zk-muted">None of those shown here wait for your approval. Show all to find them.</span> : null}
            </button>
          </>
        )}
      </IssueActionsMenu>
    </div>
  );
}

/** While choosing tickets: how many are chosen, Approve selected and Cancel. */
export function ApproveSelectionBar({ selected, onApprove, onCancel }: { selected: number; onApprove: () => void; onCancel: () => void }) {
  return (
    <div className="sticky top-16 z-10 mb-2 flex flex-wrap items-center gap-2 rounded-panel border border-zk-border bg-zk-surface px-4 py-2">
      <p role="status" className="m-0 mr-auto text-[13px] font-semibold text-zk-text">{selected} selected</p>
      <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button type="button" disabled={selected === 0} onClick={onApprove}>Approve selected</Button>
    </div>
  );
}

/** Asks before approving, approves, then says what was approved and what was skipped. */
export function ApproveDialog({ section, scope, tickets, onClose }: {
  section: ApprovalSection;
  /** Where the tickets come from, in words: "Delivered, in Web". */
  scope: string;
  tickets: ApprovableTicket[];
  onClose: (done: boolean) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  // The tickets as they were when it opened: the list behind changes as they are approved.
  const [chosen] = useState(tickets);
  const [tried, setTried] = useState<number | null>(null);
  const [report, setReport] = useState<{ approved: number; skipped: SkippedTicket[]; untried: number } | null>(null);
  const working = tried !== null && !report;
  const numbers = new Map(chosen.map((ticket) => [ticket.id, ticket.number]));

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const approve = async () => {
    let approved = 0;
    let at = 0;
    const skipped: SkippedTicket[] = [];
    setTried(0);
    try {
      while (at < chosen.length) {
        const result = await approveTicketsAction(section, chosen.slice(at, at + APPROVE_AT_ONCE).map(({ id, seen }) => ({ id, seen })));
        approved += result.approved.length;
        skipped.push(...result.skipped);
        at = Math.min(chosen.length, at + APPROVE_AT_ONCE);
        setTried(at);
      }
    } catch {
      // The report below says how many it didn't get to.
    }
    setReport({ approved, skipped, untried: chosen.length - at });
    router.refresh();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={() => onClose(report !== null)}
      onCancel={(event) => {
        if (working) event.preventDefault();
      }}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-0 text-zk-text shadow-none backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-4 p-4 sm:p-6" aria-busy={working}>
        <h2 id={`${id}-title`} className="m-0 text-lg font-bold leading-6">
          {report ? `${count(report.approved)} approved` : `Approve ${count(chosen.length)}?`}
        </h2>
        {report ? (
          <div role="status" className="flex flex-col gap-3 text-sm">
            {report.skipped.length ? (
              <section>
                <h3 className="m-0 mb-1.5 text-sm font-semibold">{count(report.skipped.length)} skipped</h3>
                <ul className="m-0 max-h-60 list-none divide-y divide-zk-divider overflow-y-auto rounded-control border border-zk-border p-0">
                  {report.skipped.map((ticket) => (
                    <li key={ticket.id} className="px-3 py-1.5">
                      <span className="font-semibold tabular-nums">{formatIssueNumber(numbers.get(ticket.id) ?? 0)}</span>
                      <span className="text-zk-muted"> · {ticket.reason}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {report.untried ? (
              <p className="m-0 font-medium text-zk-bad-fg">It stopped before {count(report.untried)}. Some of them may have been approved: check the list before you try again.</p>
            ) : null}
          </div>
        ) : (
          <>
            <p className="m-0 text-sm font-semibold">{scope}</p>
            <p className="m-0 text-sm text-zk-muted">
              {section === "needs"
                ? "Each one is confirmed and moves to Live, as Confirm does. Any that GitHub doesn't agree with, or that changed, are skipped."
                : "The current plan on each one gets your approval, as the thumbs up on its plan does. Any that changed are skipped."}
            </p>
            {working ? <p role="status" className="m-0 text-sm tabular-nums">{tried} of {chosen.length} done…</p> : null}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {report ? (
            <Button type="button" onClick={() => dialog.current?.close()}>Done</Button>
          ) : (
            <>
              <Button type="button" variant="secondary" disabled={working} onClick={() => dialog.current?.close()}>Cancel</Button>
              <Button type="button" disabled={working} onClick={approve}>{working ? "Approving…" : `Approve ${chosen.length}`}</Button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
