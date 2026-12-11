"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { claimTicketAction } from "@/app/actions/human-steps";
import { useToast } from "@/components/ui/toast";

/** "(claim)" beside Claimed by · Nobody: anyone with access takes the ticket at once, through their agent. */
export function ClaimTicketLink({ bugId }: { bugId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const toast = useToast();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        data-testid="claim-ticket-link"
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await claimTicketAction(bugId);
            if ("error" in result) {
              setError(result.error);
              return;
            }
            toast("Claimed.");
            router.refresh();
          })
        }
        className="text-xs font-semibold text-zk-accent hover:underline disabled:opacity-60"
      >
        {pending ? "(claiming…)" : "(claim)"}
      </button>
      {error ? <span role="alert" className="text-xs text-zk-bad-fg">{error}</span> : null}
    </>
  );
}
