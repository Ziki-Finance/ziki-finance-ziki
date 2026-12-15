"use client";

import type { ReactNode } from "react";
import { Button as AriaButton, Dialog, DialogTrigger, Popover, type PopoverProps } from "react-aria-components";
import { POPOVER_PANEL } from "./menu";

/**
 * The app's one popover (#app-look), on React Aria: a trigger button that opens a small panel of controls (filters,
 * pickers, a share box) beside it. Focus moves into the panel and back to the trigger on close; Escape and a click
 * outside close it. `children` may be a function that gets `close`.
 */
export function PopoverDialog({
  trigger,
  label,
  namedByTrigger = false,
  triggerClassName = "",
  panelClassName = "",
  placement = "bottom end",
  isOpen,
  onOpenChange,
  isDisabled,
  title,
  children,
}: {
  trigger: ReactNode;
  /** The trigger's and the panel's accessible name. */
  label: string;
  /** The trigger shows its own name (visible text plus any sr-only words), so `label` names only the panel. */
  namedByTrigger?: boolean;
  triggerClassName?: string;
  panelClassName?: string;
  placement?: PopoverProps["placement"];
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  isDisabled?: boolean;
  title?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <AriaButton aria-label={namedByTrigger ? undefined : label} isDisabled={isDisabled} className={`outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-electric-blue data-[focus-visible]:ring-offset-2 ${triggerClassName}`}>
        <span title={title} className="contents">{trigger}</span>
      </AriaButton>
      <Popover placement={placement} offset={4} className={`${POPOVER_PANEL} ${panelClassName}`}>
        <Dialog aria-label={label} className="outline-none">
          {({ close }) => (typeof children === "function" ? children(close) : children)}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
