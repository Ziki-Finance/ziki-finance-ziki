"use client";

import { Fragment } from "react";
import { useRouter } from "next/navigation";
import { DropdownMenu, MenuItem, MenuSection, MenuSeparator } from "@/components/ui/menu";
import { TOOL_BUTTON, TOOL_BUTTON_ON } from "@/lib/ui-style";

export type ToolbarFilterOption = { label: string; count?: number; href: string; selected: boolean };
export type ToolbarFilterGroup = { label?: string; options: ToolbarFilterOption[] };

/**
 * The issue list's filter, beside the search in the toolbar: a standard Filter
 * button that opens a menu. Each option opens the list's address with it, so the
 * list filters on the server. The button names what is on, so the active filter
 * shows while closed.
 */
export function ToolbarFilterMenu({ groups, summary, label = "Filter", multiple = false }: {
  groups: ToolbarFilterGroup[];
  /** The button's name, "Filter" unless it picks one thing (e.g. "Projects"). */
  label?: string;
  /** What is on, e.g. "My Work"; empty when nothing beyond the default is. */
  summary?: string;
  /** Several options can be on at once: the menu stays open while you pick them. */
  multiple?: boolean;
}) {
  const router = useRouter();

  return (
    <DropdownMenu
      label={summary ? `${label}: ${summary}` : label}
      trigger={
        <>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
          {summary ? `${label}: ${summary}` : label}
          <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
        </>
      }
      triggerClassName={`${TOOL_BUTTON} ${summary ? TOOL_BUTTON_ON : ""}`}
    >
      {groups.map((group, index) => (
        <Fragment key={group.label ?? index}>
          {index > 0 ? <MenuSeparator /> : null}
          <MenuSection title={group.label}>
            {group.options.map((option) => (
              <MenuItem
                key={option.label}
                textValue={option.label}
                shouldCloseOnSelect={!multiple}
                // Each option is the list's address with that filter: opened in place, without a reload.
                onAction={() => (multiple ? router.replace(option.href, { scroll: false }) : router.push(option.href))}
              >
                <span className="flex w-4 justify-center text-zk-accent" aria-hidden="true">
                  {option.selected ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                  ) : null}
                </span>
                <span className={`flex-1 ${option.selected ? "font-semibold" : ""}`}>{option.label}</span>
                {option.count === undefined ? null : <span className="font-mono text-[11px] tabular-nums text-zk-muted">{option.count}</span>}
              </MenuItem>
            ))}
          </MenuSection>
        </Fragment>
      ))}
    </DropdownMenu>
  );
}
