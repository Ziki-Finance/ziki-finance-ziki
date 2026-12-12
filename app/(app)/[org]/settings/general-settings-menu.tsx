"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { SettingsIcon } from "@/components/ui/settings-icon";
import { CONTROL_FOCUS, TOOL_BUTTON } from "@/lib/ui-style";

export function GeneralSettingsMenu({ options }: {
  options: { label: string; href: string; current: boolean }[];
}) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const dismissOnEscape = (event: KeyboardEvent) => {
      const menu = menuRef.current;
      if (event.key !== "Escape" || !menu?.open) return;
      event.preventDefault();
      menu.open = false;
      summaryRef.current?.focus();
    };
    const dismissOnOutsideClick = (event: PointerEvent) => {
      const menu = menuRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    };
    document.addEventListener("keydown", dismissOnEscape);
    document.addEventListener("pointerdown", dismissOnOutsideClick);
    return () => {
      document.removeEventListener("keydown", dismissOnEscape);
      document.removeEventListener("pointerdown", dismissOnOutsideClick);
    };
  }, []);

  if (options.length === 0) return null;

  return (
    <details
      ref={menuRef}
      className="relative ml-auto shrink-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
    >
      <summary ref={summaryRef} aria-label="More settings" title="More settings" className={TOOL_BUTTON + " w-9 cursor-pointer px-0!"}>
        <SettingsIcon size={16} />
      </summary>
      <nav aria-label="More organisation settings" className="absolute right-0 z-20 mt-2 w-52 rounded-panel border border-zk-border bg-zk-surface p-1.5">
        {options.map(({ label, href, current }) => (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            onClick={() => {
              if (menuRef.current) menuRef.current.open = false;
              summaryRef.current?.focus();
            }}
            className={`flex min-h-9 items-center rounded-control px-2.5 text-sm ${current ? "bg-zk-tint font-semibold text-zk-accent" : "text-zk-text hover:bg-zk-chip"} ${CONTROL_FOCUS}`}
          >
            {label}
          </Link>
        ))}
      </nav>
    </details>
  );
}
