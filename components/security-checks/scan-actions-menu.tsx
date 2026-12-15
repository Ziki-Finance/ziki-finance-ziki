"use client";

import { useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { removeScan } from "@/app/actions/security-assistant";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { DropdownMenu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import { useRescan } from "./use-rescan";
import { forgetChatAfterRemove } from "./security-chat";

/**
 * "More actions" on a scan's own page (17 Nov): Scan again (with agents, after a confirm: useRescan) once the
 * report is posted and on the newest scan of the site, Download report (PDF) once the report is posted, and
 * Remove scan last in red after a line, as the Assets row menu (scan-list.tsx) and GitHub, Linear and Vercel order
 * their menus: one row per action, an icon then its name, the destructive one set apart at the bottom.
 */
export function ScanActionsMenu({ checkId, site, posted, nextCheckId }: { checkId: string; site: string; posted: boolean; nextCheckId: string | null }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [removing, start] = useTransition();
  const { rescan, pending: rescanning } = useRescan();
  const pending = removing || rescanning;
  // Scan again (#security-rescan) follows a finished scan, and only the newest one of a site.
  const canRescan = posted && !nextCheckId;

  async function remove() {
    const confirmed = await confirm({
      title: `Remove ${site}?`,
      body: posted
        ? "Its report goes too, and it leaves your scans. Anything you moved to your app stays there."
        : "Agents stop checking it, and it leaves your scans.",
      confirmLabel: "Remove scan",
      tone: "danger",
    });
    if (!confirmed) return;
    start(async () => {
      const answer = await removeScan(checkId);
      if (answer.ok) {
        forgetChatAfterRemove();
        toast("Scan removed.");
        router.push("/security");
      } else {
        toast(answer.error, "error");
      }
    });
  }

  return (
    <div className="print:hidden">
      <DropdownMenu
        label="More actions"
        title="More actions"
        triggerClassName="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-zk-border bg-zk-surface text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
        menuClassName="w-56"
        trigger={
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        }
      >
        {canRescan ? (
          <MenuItem textValue="Scan again" isDisabled={pending} className="gap-2.5" onAction={() => rescan([checkId])}>
            <MenuIcon>
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 4v5h-5" />
            </MenuIcon>
            {rescanning ? "Working…" : "Scan again"}
          </MenuItem>
        ) : null}
        {/* The PDF is a secondary action (16 Nov call): people want things fixed, not a file. */}
        {posted ? (
          <MenuItem textValue="Download report (PDF)" href={`/security/checks/${checkId}/report.pdf`} className="gap-2.5 hover:no-underline">
            <MenuIcon>
              <path d="M12 4v11" />
              <path d="M7 10l5 5 5-5" />
              <path d="M5 20h14" />
            </MenuIcon>
            Download report (PDF)
          </MenuItem>
        ) : null}
        <MenuSeparator />
        <MenuItem textValue="Remove scan" tone="danger" isDisabled={pending} className="gap-2.5" onAction={remove}>
          <MenuIcon>
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </MenuIcon>
          Remove scan
        </MenuItem>
      </DropdownMenu>
    </div>
  );
}

/** One menu row's icon: the same 16px stroke drawing for every action. */
function MenuIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      {children}
    </svg>
  );
}
