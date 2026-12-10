"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * The ⋯ menu beside Add agent on Your agents (#1700): shows or hides deleted agents. Opening focuses its item; a click
 * outside or Escape closes it.
 */
export function AgentsListMenu({
  deletedCount,
  showDeleted,
  onToggleDeleted,
}: {
  deletedCount: number;
  showDeleted: boolean;
  onToggleDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>("[role=menuitem]:not([disabled])")?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const row =
    "flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2 text-left text-[13px] font-medium text-zk-text hover:bg-zk-chip focus-visible:bg-zk-chip focus-visible:outline-none disabled:cursor-default disabled:opacity-60";

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-label="More agent options"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((now) => !now)}
        className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-zk-border text-zk-muted hover:bg-zk-chip hover:text-zk-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open ? (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          tabIndex={-1}
          aria-label="More agent options"
          className="absolute right-0 top-full z-30 mt-1 min-w-[220px] overflow-hidden rounded-panel border border-zk-border bg-zk-surface py-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            disabled={deletedCount === 0 && !showDeleted}
            className={row}
            onClick={() => {
              setOpen(false);
              button.current?.focus();
              onToggleDeleted();
            }}
          >
            <span>{showDeleted ? "Hide deleted agents" : "View deleted agents"}</span>
            <span className="tabular-nums text-xs text-zk-muted">{deletedCount}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
