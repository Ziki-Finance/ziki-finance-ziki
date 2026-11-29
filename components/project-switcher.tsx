"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

export type ProjectSwitchOption = {
  label: string;
  href: string;
  selected: boolean;
  /** The project's settings, for admins: a gear at the right of its row. */
  settingsHref?: string;
};

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";
const NAME = "whitespace-nowrap text-[15px] font-semibold";

/**
 * The app's name at the top of the Overview, and the project the list shows.
 *
 * - Every project: the name and a caret, one button that opens the projects menu below it.
 * - One project: a breadcrumb, "App / Project". The app's name goes back to every project; the project and its caret
 *   open the menu.
 *
 * The menu has a small "Projects" title, every project with the current one ticked (or, with only one project, a line
 * saying projects will show up here), and, for admins, Manage projects under a divider. Each option is a link, so the switch happens on the server and the tab is kept.
 */
export function ProjectSwitcher({ name, options, manageHref }: {
  name: string;
  /** "All projects" first, then each project; empty when the organisation has only one project. */
  options: ProjectSwitchOption[];
  /** The organisation's project settings, for admins. */
  manageHref?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const all = options[0] as ProjectSwitchOption | undefined;
  const picked = options.slice(1).find((option) => option.selected) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const caret = <svg aria-hidden="true" className="shrink-0 text-zk-muted" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>;
  const trigger = (
    <button
      ref={buttonRef}
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className={`-mx-1.5 inline-flex items-center gap-1.5 rounded-control px-1.5 py-0.5 text-left transition hover:bg-zk-text/[0.06] ${open ? "bg-zk-text/[0.06]" : ""} ${focus}`}
    >
      {/* The accessible name starts with the visible text (WCAG label-in-name). */}
      <span className={`${NAME} text-zk-text`}>{picked ? picked.label : name}</span>
      <span className="sr-only">, switch project</span>
      {caret}
    </button>
  );

  const menu = open ? (
    <div ref={menuRef} role="menu" className="absolute -left-1.5 top-full z-50 mt-1 w-max min-w-56 rounded-xl border border-zk-border bg-zk-surface py-1.5 text-left shadow-none">
      <p className="m-0 px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-zk-muted">Projects</p>
      {options.length === 0 ? (
        // Only one project: say where projects will show up once there are more.
        <p className="m-0 max-w-64 whitespace-normal px-3 pb-2 pt-0.5 text-[12.5px] leading-snug text-zk-muted">
          Your projects show up here. Add one to keep separate work apart, such as a web app and a mobile app, then switch between them.
        </p>
      ) : null}
      {options.map((option) => (
        <div key={option.href} className="flex items-center hover:bg-zk-chip">
        <Link
          href={option.href}
          role="menuitemradio"
          aria-checked={option.selected}
          onClick={() => setOpen(false)}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-3 pr-2 text-[13px] text-zk-text"
        >
          <span className="flex w-4 justify-center text-zk-accent" aria-hidden="true">
            {option.selected ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
            ) : null}
          </span>
          <span className={`flex-1 whitespace-nowrap ${option.selected ? "font-semibold" : ""}`}>{option.label}</span>
        </Link>
        {option.settingsHref ? (
          // Straight to this project's settings.
          <Link
            href={option.settingsHref}
            role="menuitem"
            aria-label={`${option.label} settings`}
            title={`${option.label} settings`}
            onClick={() => setOpen(false)}
            className={`mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-zk-muted transition hover:bg-zk-text/[0.08] hover:text-zk-text ${focus}`}
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
          </Link>
        ) : null}
        </div>
      ))}
      {manageHref ? (
        <div className="mt-1.5 border-t border-zk-divider pt-1.5">
          <Link
            href={manageHref}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-1.5 text-[13px] text-zk-text hover:bg-zk-chip"
          >
            <span className="flex w-4 justify-center text-zk-muted" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></svg>
            </span>
            <span className="flex-1 whitespace-nowrap">Manage projects</span>
          </Link>
        </div>
      ) : null}
    </div>
  ) : null;
  // The menu opens just under the trigger, its left edge in line with the trigger's highlighted box (the button reaches 6px past the text).
  const anchored = <span className="relative">{trigger}{menu}</span>;

  return (
    <div className="flex shrink-0 items-center">
      {picked && all ? (
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5">
          <Link href={all.href} className={`${NAME} rounded-control text-zk-muted transition hover:text-zk-text ${focus}`}>{name}</Link>
          <span aria-hidden="true" className="text-[15px] text-zk-muted">/</span>
          <span className="ml-1.5">{anchored}</span>
        </nav>
      ) : (
        anchored
      )}
    </div>
  );
}
