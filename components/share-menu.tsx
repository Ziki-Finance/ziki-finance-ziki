"use client";

import { useState } from "react";
import { DropdownMenu, MenuItem } from "@/components/ui/menu";
import { copyText } from "@/lib/clipboard";
import { publicOrgFeedbackPath } from "@/lib/public-project-paths";

/**
 * The share icon beside a project's lists: a drop menu to invite your team (for those who may invite) or to share
 * the organisation's feedback portal, whose address you can copy or open.
 */
export function ShareMenu({ orgSlug, inviteHref }: { orgSlug: string; /** Where owners and admins invite people; none for others. */ inviteHref?: string }) {
  const [copied, setCopied] = useState(false);
  const portalPath = publicOrgFeedbackPath(orgSlug);

  async function copyPortal() {
    const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://ziki.dev";
    if (await copyText(`${origin}${portalPath}`)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <DropdownMenu
      label="Share"
      title="Share"
      menuClassName="w-80"
      triggerClassName="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border bg-zk-surface transition border-zk-border text-zk-text2 not-aria-expanded:hover:bg-zk-chip not-aria-expanded:hover:text-zk-text aria-expanded:border-electric-blue-strong aria-expanded:text-electric-blue-strong"
      trigger={
        /* Share: three joined dots. */
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
        </svg>
      }
    >
      {inviteHref ? (
        <MenuItem href={inviteHref} textValue="Invite your team">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0 text-zk-text2">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M19 8v6M22 11h-6" />
          </svg>
          <span className="min-w-0">
            <span className="block text-[13.5px] font-medium text-zk-text">Invite your team</span>
            <span className="block text-[12px] font-normal text-zk-muted">Add people to work on this with you.</span>
          </span>
        </MenuItem>
      ) : null}
      {/* Stays open so "Copied" shows. */}
      <MenuItem onAction={copyPortal} shouldCloseOnSelect={false} textValue="Share the feedback portal">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0 text-zk-text2">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-medium text-zk-text">{copied ? "Copied the feedback portal link" : "Share the feedback portal"}</span>
          <span className="block truncate text-[12px] font-normal text-zk-muted">ziki.dev{portalPath}</span>
        </span>
      </MenuItem>
      <MenuItem href={portalPath} target="_blank" textValue="Open the feedback portal">
        <span className="w-4 shrink-0" aria-hidden="true" />
        <span className="text-[12.5px] text-zk-accent">Open the feedback portal ↗</span>
      </MenuItem>
    </DropdownMenu>
  );
}
