"use client";

import { DropdownMenu, MenuItem } from "@/components/ui/menu";

/** The ⋯ menu beside Add agent on Your agents (#1700): shows or hides deleted agents. */
export function AgentsListMenu({
  deletedCount,
  showDeleted,
  onToggleDeleted,
}: {
  deletedCount: number;
  showDeleted: boolean;
  onToggleDeleted: () => void;
}) {
  return (
    <DropdownMenu
      label="More agent options"
      title="More"
      triggerClassName="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-zk-border text-zk-muted hover:bg-zk-chip hover:text-zk-text"
      menuClassName="min-w-[220px]"
      trigger={
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      }
    >
      <MenuItem
        textValue={showDeleted ? "Hide deleted agents" : "View deleted agents"}
        isDisabled={deletedCount === 0 && !showDeleted}
        className="justify-between gap-3"
        onAction={onToggleDeleted}
      >
        <span>{showDeleted ? "Hide deleted agents" : "View deleted agents"}</span>
        <span className="tabular-nums text-xs text-zk-muted">{deletedCount}</span>
      </MenuItem>
    </DropdownMenu>
  );
}
