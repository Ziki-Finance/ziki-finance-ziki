"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { rescanCost, rescanSite } from "@/app/actions/security-assistant";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";

/**
 * Scan again with agents (#security-rescan, 17 Nov), from the scan page's menu or the Assets list: a confirm with
 * what it covers first, then the new scan's page.
 */
export function useRescan() {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();

  /** Scan the given scans again: one confirm for all of them, then each is started. */
  function rescan(checkIds: string[]) {
    start(async () => {
      const quotes = await Promise.all(checkIds.map((id) => rescanCost(id)));
      const failed = quotes.find((quote) => !quote.ok);
      if (failed && !failed.ok) {
        toast(failed.error, "error");
        return;
      }
      const ready = quotes.flatMap((quote) => (quote.ok ? [quote] : []));
      const first = ready[0];
      if (!first) return;
      const earlier = ready.reduce((sum, quote) => sum + quote.earlier, 0);
      const one = ready.length === 1;
      const confirmed = await confirm({
        title: one ? `Scan ${first.site} again?` : `Scan ${ready.length} targets again?`,
        body:
          `The same checks as last time: the ${earlier} ${earlier === 1 ? "problem" : "problems"} found before ${earlier === 1 ? "is" : "are"} rechecked to see what's fixed.`,
        confirmLabel: "Scan again",
      });
      if (!confirmed) return;
      const started: string[] = [];
      for (const id of checkIds) {
        const outcome = await rescanSite(id);
        if (!outcome.ok) {
          toast(outcome.error, "error");
          break;
        }
        started.push(outcome.checkId);
      }
      if (!started.length) return;
      // No toast (17 Nov, Tolu): the new scan's page shows it working, with the same progress as a first scan.
      if (one) router.push(`/security/checks/${encodeURIComponent(started[0]!)}`);
      else router.refresh();
    });
  }

  return { rescan, pending };
}
