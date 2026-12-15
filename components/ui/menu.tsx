"use client";

import type { ReactNode } from "react";
import {
  Button as AriaButton,
  Header,
  Menu as AriaMenu,
  MenuItem as AriaMenuItem,
  MenuSection as AriaMenuSection,
  MenuTrigger,
  Popover,
  Separator,
  type Key,
  type MenuItemProps as AriaMenuItemProps,
  type PopoverProps,
} from "react-aria-components";

/**
 * The app's one dropdown menu (#app-look), on React Aria: a trigger button, then a list of actions in a white panel.
 * Arrow keys, Home/End, typing to jump, Escape and a click outside all work; focus returns to the trigger on close.
 * Use it for every menu of actions (⋯ menus, account menu, switchers); a menu of choices that sets a value is a
 * Select, and a panel of controls is a PopoverDialog.
 */
export function DropdownMenu({
  trigger,
  label,
  namedByTrigger = false,
  triggerClassName = "",
  menuClassName = "",
  placement = "bottom end",
  isDisabled,
  isOpen,
  onOpenChange,
  onAction,
  title,
  children,
}: {
  /** What the trigger button shows: an icon, a name, a chevron. */
  trigger: ReactNode;
  /** The trigger's and the menu's accessible name, such as "Actions for Ada". */
  label: string;
  /** The trigger shows its own name (visible text plus any sr-only words), so `label` names only the panel. */
  namedByTrigger?: boolean;
  triggerClassName?: string;
  menuClassName?: string;
  placement?: PopoverProps["placement"];
  isDisabled?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called with a chosen item's id, for items without their own onAction or href. */
  onAction?: (key: Key) => void;
  /** The trigger's hover text. */
  title?: string;
  children: ReactNode;
}) {
  return (
    <MenuTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <AriaButton aria-label={namedByTrigger ? undefined : label} isDisabled={isDisabled} className={`outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-electric-blue data-[focus-visible]:ring-offset-2 ${triggerClassName}`}>
        {/* A span carries the hover text: React Aria's Button takes no title. */}
        <span title={title} className="contents">{trigger}</span>
      </AriaButton>
      <Popover placement={placement} offset={4} className={`${POPOVER_PANEL} min-w-[200px] py-1 ${menuClassName}`}>
        <AriaMenu aria-label={label} onAction={onAction} className="max-h-[inherit] overflow-auto outline-none">
          {children}
        </AriaMenu>
      </Popover>
    </MenuTrigger>
  );
}

/** The white panel every menu and popover opens in. */
export const POPOVER_PANEL =
  "z-50 overflow-hidden rounded-panel border border-zk-border bg-zk-surface text-zk-text shadow-lg outline-none";

/** One action in a DropdownMenu; `tone="danger"` reddens it. An `href` makes it a link. */
export function MenuItem({ tone, className = "", children, ...props }: Omit<AriaMenuItemProps, "className" | "children"> & { tone?: "danger"; className?: string; children: ReactNode }) {
  return (
    <AriaMenuItem
      {...props}
      textValue={props.textValue ?? (typeof children === "string" ? children : undefined)}
      className={`flex w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-left text-[13px] font-medium outline-none data-[focused]:bg-zk-chip data-[disabled]:cursor-default data-[disabled]:opacity-60 ${tone === "danger" ? "text-zk-bad-fg" : "text-zk-text"} ${className}`}
    >
      {children}
    </AriaMenuItem>
  );
}

/** A line between groups of items: safe actions, then destructive ones. */
export function MenuSeparator() {
  return <Separator className="my-1 border-t border-zk-border" />;
}

/** A titled group of items. */
export function MenuSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <AriaMenuSection>
      {title ? <Header className="px-3.5 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-zk-muted">{title}</Header> : null}
      {children}
    </AriaMenuSection>
  );
}
