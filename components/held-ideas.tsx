"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { approveHumanGateAction } from "@/app/actions/human-approval";
import { formatIssueNumber } from "@/lib/issue-number";
import { IssueThumb } from "@/components/work-feed";

export type HeldIdeaRow = {
  id: string;
  number: number;
  title: string;
  approvals: number;
  rejections: number;
  needed: number;
  href: string;
  projectName: string | null;
  myDecision: "approved" | "rejected" | null;
  mine: boolean;
};

/**
 * Needs your approval (#human-approval-gate): the ideas held until enough people approve them, every kind, at the top
 * of the Overview's Design Changes tab. Each says the approvals so far, with Approve
 * and Reject (the idea's page has the same). A rejection keeps it held.
 */
export function HeldIdeas({ ideas }: { ideas: HeldIdeaRow[] }) {
  if (ideas.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col divide-y divide-zk-border p-0" aria-label="Ideas held for approval">
      {ideas.map((idea) => <HeldIdeaItem key={idea.id} idea={idea} />)}
    </ul>
  );
}

function HeldIdeaItem({ idea }: { idea: HeldIdeaRow }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();
  const decide = (decision: "approved" | "rejected") => {
    setError(null);
    startTransition(async () => {
      const result = await approveHumanGateAction({ kind: "idea", id: idea.id }, decision);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      toast(decision === "approved" ? "Approval recorded." : "Rejection recorded. It stays held.");
      router.refresh();
    });
  };
  return (
    <li className="flex flex-col gap-2 bg-zk-surface px-3 py-3.5 transition hover:bg-zk-chip sm:flex-row sm:items-center sm:gap-4">
      <Link href={idea.href} className="flex min-w-0 flex-1 items-center gap-4 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue-strong">
        <IssueThumb item={{ title: idea.title, files: [] }} />
        <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-zk-text">{idea.title}</span>
        <span className="mt-0.5 block truncate text-[13px] text-zk-muted">
          {idea.projectName ? <>{idea.projectName} · </> : null}
          <span className="tabular-nums">{formatIssueNumber(idea.number)}</span>
          {" · "}
          <span className="tabular-nums">{idea.approvals} of {idea.needed}</span> approvals
          {idea.rejections > 0 ? <>, <span className="tabular-nums">{idea.rejections}</span> rejected</> : null}
        </span>
        {error ? <span role="alert" className="mt-1 block text-xs text-zk-bad-fg">{error}</span> : null}
        </span>
      </Link>
      {idea.mine ? (
        <span className="shrink-0 text-xs text-zk-muted">Yours: others approve it</span>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" disabled={pending || idea.myDecision === "approved"} onClick={() => decide("approved")}>
            {idea.myDecision === "approved" ? "Approved" : "Approve"}
          </Button>
          <Button type="button" variant="secondary" disabled={pending || idea.myDecision === "rejected"} onClick={() => decide("rejected")}>
            {idea.myDecision === "rejected" ? "Rejected" : "Reject"}
          </Button>
        </div>
      )}
    </li>
  );
}
