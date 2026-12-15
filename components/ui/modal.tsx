"use client";

import type { PointerEvent, ReactNode } from "react";
import { Dialog, Heading, Modal as AriaModal, ModalOverlay } from "react-aria-components";

const WIDTHS = { sm: "w-[min(28rem,calc(100vw-2rem))]", md: "w-[min(36rem,calc(100vw-2rem))]", lg: "w-[min(48rem,calc(100vw-2rem))]", xl: "w-[min(64rem,calc(100vw-2rem))]" } as const;

/**
 * The app's one modal dialog (#app-look), on React Aria: a dimmed backdrop and a white panel with a heading. Focus is
 * trapped inside and returns where it was; Escape closes it, and so does a click on the backdrop unless
 * `isDismissable` is false. Controlled: the caller keeps `isOpen` and is told through `onOpenChange`. `children` may
 * be a function that gets `close`.
 */
export function Modal({
  isOpen,
  onOpenChange,
  title,
  description,
  size = "sm",
  isDismissable = true,
  role = "dialog",
  className = "",
  hideTitle = false,
  overlayClassName = "z-50 bg-black/50 p-4",
  onOverlayPointerDown,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The heading, and the dialog's accessible name. */
  title: ReactNode;
  /** A line under the heading. */
  description?: ReactNode;
  size?: keyof typeof WIDTHS;
  isDismissable?: boolean;
  /** "alertdialog" for a question that must be answered, such as Confirm. */
  role?: "dialog" | "alertdialog";
  className?: string;
  /** Keep the heading for screen readers only, when the content shows its own. */
  hideTitle?: boolean;
  /** The backdrop's layer, dimming and padding: a full-screen step on phones, a blur, a higher layer. */
  overlayClassName?: string;
  /** Pointer presses anywhere in the dialog or on its backdrop, such as to keep them from a popover underneath. */
  onOverlayPointerDown?: (event: PointerEvent<HTMLDivElement>) => void;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable}
      onPointerDown={onOverlayPointerDown}
      className={`fixed inset-0 flex items-center justify-center overflow-y-auto ${overlayClassName}`}
    >
      <AriaModal className={`${WIDTHS[size]} max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-panel border border-zk-border bg-zk-surface p-5 text-zk-text shadow-xl outline-none ${className}`}>
        <Dialog role={role} className="outline-none">
          {({ close }) => (
            <>
              <Heading slot="title" className={hideTitle ? "sr-only" : "m-0 text-base font-semibold"}>{title}</Heading>
              {description ? <p className="m-0 mt-2 text-sm text-zk-muted">{description}</p> : null}
              {typeof children === "function" ? children(close) : children}
            </>
          )}
        </Dialog>
      </AriaModal>
    </ModalOverlay>
  );
}
