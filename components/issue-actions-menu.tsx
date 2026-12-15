"use client";

import type { ReactNode } from "react";
import { PopoverDialog } from "@/components/ui/popover";

/**
 * The issue's less common actions (Mark as duplicate, Delete) behind one icon
 * at the top right of the issue page. It stays open while an action's own
 * panel or confirmation is in use, and closes with the icon or Escape.
 *
 * `plain`: the dots alone, with no circle around them (a row's menu in a list). `label` names the menu. Children given as
 * a function get `close`, for an action that has nothing more to show in the panel.
 */
export function IssueActionsMenu({ children, plain = false, label = "More actions" }: { children: ReactNode | ((close: () => void) => ReactNode); plain?: boolean; label?: string }) {
  return (
    <div className="print:hidden" data-testid="issue-actions-menu">
      <PopoverDialog
        label={label}
        title={label}
        trigger={
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        }
        triggerClassName={plain
          ? "inline-flex cursor-pointer h-8 w-8 items-center justify-center text-zk-muted hover:text-zk-text"
          : "inline-flex cursor-pointer h-10 w-10 items-center justify-center rounded-full border border-zk-border bg-zk-surface text-zk-text2 hover:bg-zk-chip hover:text-zk-text"}
        panelClassName="min-w-[240px] max-w-[calc(100vw-2rem)] p-1.5"
      >
        {(close) => (
          // Following a link in the menu (Activity) closes it.
          <div
            onClickCapture={(event) => {
              if ((event.target as Element).closest("a")) close();
            }}
            className="flex flex-col items-stretch gap-0.5"
          >
            {typeof children === "function" ? children(close) : children}
          </div>
        )}
      </PopoverDialog>
    </div>
  );
}
