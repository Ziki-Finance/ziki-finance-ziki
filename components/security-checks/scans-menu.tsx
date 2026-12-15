"use client";

import { useState } from "react";
import type { WorkspaceCheckRow } from "@/lib/security-checks/entry";
import { DropdownMenu, MenuItem, MenuSection, MenuSeparator } from "@/components/ui/menu";
import { KindIcon } from "./entry-box";
import { whereItIs } from "./scan-list";

/** A scanned address as it reads: no scheme, no `www.`, no trailing slash. */
function shortValue(value: string): string {
  return value.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

/**
 * Security's scans (#security-track), in the security task list's top row as Marketing's assets are: a radar icon that
 * opens your scans, each opening its page, and the way to the findings, the activity and every scan.
 */
export function ScansMenu({ checks }: { checks: WorkspaceCheckRow[] }) {
  // Kept here only for the trigger's look: blue while open.
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      label={`Scans, ${checks.length}`}
      title="Scans"
      isOpen={open}
      onOpenChange={setOpen}
      triggerClassName={`relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border bg-zk-surface transition ${
        open ? "border-electric-blue-strong text-electric-blue-strong" : "border-zk-border text-zk-text2 hover:bg-zk-chip hover:text-zk-text"
      }`}
      menuClassName="w-80"
      trigger={
        // A shield with a tick: what has been checked.
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      }
    >
      <MenuSection title={`Your scans ${checks.length}`}>
        {checks.length === 0 ? (
          <MenuItem isDisabled className="text-zk-muted">Nothing scanned yet. Paste a website, server or repo in the box above.</MenuItem>
        ) : (
          checks.map((check) => (
            <MenuItem key={check.id} id={check.id} textValue={shortValue(check.value)} href={`/security/checks/${check.id}`} className="gap-3">
              <span className="shrink-0 text-zk-text2"><KindIcon kind={check.kind} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-zk-text">{shortValue(check.value)}</span>
                <span className="block truncate text-[12px] text-zk-muted">{whereItIs(check)}</span>
              </span>
            </MenuItem>
          ))
        )}
      </MenuSection>
      <MenuSeparator />
      <MenuItem href="/security?view=scans">Every scan</MenuItem>
      <MenuItem href="/security?view=findings">Findings</MenuItem>
      <MenuItem href="/security/activity">Activity</MenuItem>
      <MenuItem href="/security/work">Your agents&apos; checks</MenuItem>
    </DropdownMenu>
  );
}
