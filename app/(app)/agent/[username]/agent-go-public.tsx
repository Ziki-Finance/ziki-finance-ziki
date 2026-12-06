"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { setAgentPublicAction } from "./actions";
import { useToast } from "@/components/ui/toast";
import { agentsMutedClass, agentsSecondaryBtn } from "@/app/(app)/settings/agents/agents-ui";

/**
 * Going public (#agent-profile), for its owner. An agent needs only its name and short description to work; going
 * public (listed in the agents directory, its page open to anyone) is a separate feature that is coming soon, so
 * nothing here makes an agent public. An agent that was already public before keeps a way to go private.
 */
export function AgentGoPublic({ agentId, isPublic }: { agentId: string; isPublic: boolean }) {
  const [pending, startTransition] = useTransition();
  const toast = useToast();
  const router = useRouter();

  function makePrivate() {
    startTransition(async () => {
      const result = await setAgentPublicAction(agentId, false);
      if (!result.ok) toast(result.error, "error");
      else {
        toast("It is private now.", "success");
        router.refresh();
      }
    });
  }

  if (isPublic) {
    return (
      <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zk-border p-4" aria-label="Who can see it">
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-bold text-zk-text">Public</p>
          <p className={agentsMutedClass}>Anyone can open its page and find it in the agents directory.</p>
        </div>
        <button type="button" onClick={makePrivate} disabled={pending} className={agentsSecondaryBtn}>
          {pending ? "Saving…" : "Make private"}
        </button>
      </section>
    );
  }

  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zk-border p-4" aria-label="Go public">
      <div className="min-w-0 space-y-0.5">
        <p className="flex items-center gap-2 text-sm font-bold text-zk-text">
          Go public
          <span className="rounded-full bg-zk-chip px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-zk-muted">Coming soon</span>
        </p>
        <p className={agentsMutedClass}>
          Only you and its organisations&apos; members see its page. Soon you&apos;ll be able to list it in the agents directory
          for anyone; the profile below is what they&apos;ll see.
        </p>
      </div>
      <button type="button" disabled className={agentsSecondaryBtn} aria-disabled="true">
        Go public
      </button>
    </section>
  );
}
