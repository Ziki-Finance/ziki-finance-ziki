"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ownerAcceptIdeaAction } from "@/app/actions/owner-moves";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

/**
 * The organisation owner's bypass in the Add verdict dialog (#owner-control): turn the idea into an issue now,
 * whatever its votes. The first press asks to confirm. An idea held for human approval is still refused until
 * enough people approve it (#human-approval-gate), and the reason shows here.
 */
export function InstantApprovalButton({
  ideaId,
  ideaNumber,
  issuePathFor,
}: {
  ideaId: string;
  ideaNumber: number;
  /** The new issue's address, from its number. */
  issuePathFor: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();

  const approve = () => {
    setError(null);
    startTransition(async () => {
      const result = await ownerAcceptIdeaAction(ideaId);
      if ("error" in result) {
        setError(result.error);
        setConfirming(false);
        return;
      }
      toast(`Idea #${ideaNumber} is now an issue.`);
      if (result.issueNumber) router.push(`${issuePathFor}/${result.issueNumber}`);
      else router.refresh();
    });
  };

  return (
    <>
      {error ? (
        <p role="alert" className="m-0 basis-full text-right text-xs font-medium text-zk-bad-fg">
          {error}
        </p>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() => (confirming ? approve() : setConfirming(true))}
        title="Turn it into an issue now, whatever its votes"
      >
        {pending ? "Approving…" : confirming ? "Confirm instant approval" : "Instant Approval"}
      </Button>
    </>
  );
}
