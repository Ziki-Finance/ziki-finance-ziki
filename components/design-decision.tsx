"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { designDecisionAction } from "@/app/actions/ticket-review";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ApprovalButton, ApprovalCard } from "@/components/approval-card";
import { designLabels, type DesignReview } from "@/lib/design-review";
import { FIELD_CONTROL, PRIMARY_ACTION, SECONDARY_ACTION } from "@/lib/ui-style";
import type { PlanDesign } from "@/lib/ticket-plan";

export type ReviewRights = { allowed: boolean; voted: boolean; approvals: number; needed: number };

export type Decision = { bugId: string; review: DesignReview; rights: ReviewRights };

type Input = Parameters<typeof designDecisionAction>[0];

export function useDesignDecision() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const submit = (input: Input, done: () => void) => {
    setError("");
    start(async () => {
      try {
        const result = await designDecisionAction(input);
        if (result.error) { setError(result.error); return; }
        done();
        router.refresh();
      } catch {
        setError("Could not save your decision. Refresh the ticket and try again.");
      }
    });
  };
  return { busy, error, submit, clearError: () => setError("") };
}

export function DesignDecision({ bugId, review, designs, rights, reviewers }: {
  bugId: string; review: DesignReview; designs: PlanDesign[]; rights?: ReviewRights; reviewers: string[];
}) {
  const confirm = useConfirm();
  const [writing, setWriting] = useState(false);
  const [plan, setPlan] = useState("");
  const { busy, error, submit, clearError } = useDesignDecision();
  const finished = review.step === "approved" || review.step === "waived";
  const showDesigns = !finished && designs.length > 0 && !review.changes && !review.waived;
  const canWaive = rights?.allowed && !rights.voted && !finished && !review.selectedAttachmentId;
  const selected = designs.find(d => d.id === review.selectedAttachmentId);

  async function waive() {
    if (!review.versionId && !writing) { setWriting(true); return; }
    if (!await confirm({
      title: "Approve without designs?",
      body: "This skips visual review. The agent will decide how the interface looks from the written plan. Your approval will be recorded.",
      confirmLabel: "Approve without designs", tone: "danger",
    })) return;
    submit({ bugId, versionId: review.versionId, action: "waive", plan, warningAccepted: true }, () => setWriting(false));
  }

  return (
    <ApprovalCard label="Design review" actions={rights && !finished ? (
      <span className="text-xs tabular-nums text-zk-muted">{rights.approvals} of {rights.needed}</span>
    ) : null}>
      <div aria-live="polite">
        <strong className={finished ? "inline-flex rounded-full bg-zk-ok-bg px-2.5 py-1 text-xs text-zk-ok-fg" : "font-semibold"}>
          {review.step === "changes_requested" ? "Design changes requested" : designLabels[review.step]}
        </strong>
        {selected ? <p className="m-0 mt-1 text-sm text-zk-text2">{selected.filename.replace(/\.[^.]+$/, "")}</p> : null}
        {review.step === "requested" && !review.waived ? <p className="m-0 mt-1 text-xs text-zk-muted">Waiting for a brief plan and two design options.</p> : null}
        {review.waived && !finished ? <p className="m-0 mt-1 text-xs text-zk-muted">A reviewer proposed skipping visual review.</p> : null}
        {finished && reviewers.length ? <p className="m-0 mt-1 text-xs text-zk-muted">Approved by {reviewers.join(", ")}</p> : null}
        {rights?.voted ? <p className="m-0 mt-1 text-xs text-zk-ok-fg">Your approval is recorded.</p> : null}
      </div>
      {!writing && (showDesigns || canWaive) ? (
        <div className="flex flex-wrap items-center gap-2">
          {showDesigns ? <a href="#designs" className={SECONDARY_ACTION + " h-8! px-3! text-xs!"}>Review designs</a> : null}
          {canWaive ? <ApprovalButton disabled={busy} onClick={waive}>Approve without designs</ApprovalButton> : null}
        </div>
      ) : null}
      {writing && !finished ? (
        <>
          <label className="block text-xs font-medium">Brief plan (required)
            <textarea rows={3} className={FIELD_CONTROL + " mt-2 py-2"} placeholder="What should change and why?" maxLength={2000} value={plan} onChange={e => setPlan(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY_ACTION} disabled={busy || !plan.trim()} onClick={waive}>Continue</button>
            <button type="button" disabled={busy} className={SECONDARY_ACTION} onClick={() => { clearError(); setWriting(false); }}>Cancel</button>
          </div>
        </>
      ) : null}
      {error ? <p role="alert" className="m-0 text-xs text-zk-bad-fg">{error}</p> : null}
    </ApprovalCard>
  );
}
