"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { approveHumanGateAction } from "@/app/actions/human-approval";

export type HumanApprovalDecisionRow = {
  userId: string;
  name: string;
  image: string | null;
  decision: "approved" | "rejected";
};

/**
 * An idea's Human approval panel (#human-approval-gate), above its verdicts: what it is held for and the rule, how
 * many have approved against how many are needed, each person who decided with their photo, and Approve or Reject
 * for someone who still can.
 */
export function HumanApprovalPanel({
  ideaId,
  label,
  reason,
  approvals,
  needed,
  satisfied,
  decisions,
  canDecide,
}: {
  ideaId: string;
  label: string;
  reason: string | null;
  approvals: number;
  needed: number;
  satisfied: boolean;
  decisions: HumanApprovalDecisionRow[];
  /** The viewer may still approve or reject: not its reporter, and hasn't approved. */
  canDecide: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();

  const decide = (decision: "approved" | "rejected") => {
    setError(null);
    startTransition(async () => {
      const result = await approveHumanGateAction({ kind: "issue", id: ideaId }, decision);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      toast(decision === "approved" ? "Approval recorded." : "Rejection recorded. It stays held.");
      router.refresh();
    });
  };

  return (
    <section
      aria-labelledby="human-approval-heading"
      data-testid="human-approval-panel"
      className={`flex flex-col gap-3 rounded-panel border p-5 sm:p-[22px] ${satisfied ? "border-zk-border bg-zk-surface" : "border-zk-warn-bd bg-zk-warn-bg"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="human-approval-heading" className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="4" /><path d="M5 21v-1a7 7 0 0 1 14 0v1" /></svg>
          Human approval
        </h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${satisfied ? "bg-zk-ok-bg text-zk-ok-fg" : "bg-zk-surface text-zk-warn-fg"}`}>
          {satisfied ? "Approved" : `${approvals} of ${needed} approvals`}
        </span>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="m-0 text-[15px] font-semibold text-zk-text">{label}</p>
          {reason ? <p className="m-0 text-[13px] text-zk-text2">{reason}</p> : null}
          {satisfied ? null : (
            <p className="m-0 text-[13px] text-zk-text2">It can&apos;t become an issue until {needed === 1 ? "a person approves" : `${needed} people approve`} it.</p>
          )}
        </div>

        {/* Who decided, then Approve or Reject: on the right. */}
        <div className="flex shrink-0 flex-col gap-3 sm:min-w-72">
          {decisions.length > 0 ? (
            <ul className="m-0 grid list-none grid-cols-[auto_auto_auto] items-center justify-end gap-x-2.5 gap-y-2 p-0" aria-label="Who decided">
              {decisions.map((row) => (
                <li key={row.userId} className="contents text-sm">
                  <Avatar name={row.name} image={row.image} size="md" />
                  <span className="text-sm font-semibold text-zk-text">{row.name}</span>
                  <span title={row.decision === "approved" ? "Approved" : "Rejected"} className={`inline-flex ${row.decision === "approved" ? "text-zk-ok-fg" : "text-zk-bad-fg"}`}>
                    {row.decision === "approved" ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 10v12" /><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" /></svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17 14V2" /><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" /></svg>
                    )}
                    <span className="sr-only">{row.decision === "approved" ? "approved" : "rejected"}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-[13px] text-zk-muted">Nobody has decided yet.</p>
          )}
          {canDecide ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="secondary" disabled={pending} onClick={() => decide("rejected")}>
                Reject
              </Button>
              <Button type="button" disabled={pending} onClick={() => decide("approved")}>
                {pending ? "Saving…" : "Approve"}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
      {error ? (
        <p role="alert" className="m-0 text-xs text-zk-bad-fg">
          {error}
        </p>
      ) : null}
    </section>
  );
}
