"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-electric-blue";

/**
 * The task sidebar (#marketing-task-sidebar): a white panel on the right with Details and Activity tabs. A task card
 * opens it with `?task=`; ×, Esc or a click beside it closes it by going back to the page without the task.
 */
export function TaskSidebar({ closeHref, label, details, activity, activityCount }: {
  closeHref: string;
  label: string;
  details: ReactNode;
  activity: ReactNode;
  activityCount: number;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"details" | "activity">("details");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") router.replace(closeHref, { scroll: false });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [closeHref, router]);

  const tabClass = (on: boolean) =>
    `-mb-px inline-flex h-12 items-center gap-1.5 border-b-2 text-[14px] transition ${focus} ${on ? "border-zk-text font-medium text-zk-text" : "border-transparent text-zk-muted hover:text-zk-text"}`;
  return (
    <div className="fixed inset-0 z-50 print:hidden">
      <Link href={closeHref} scroll={false} replace tabIndex={-1} aria-label="Close task" className="absolute inset-0 cursor-default bg-black/10" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="zk-task-sidebar absolute inset-y-3 right-3 flex w-[min(460px,calc(100vw-24px))] flex-col overflow-hidden rounded-panel border border-zk-border bg-zk-surface"
      >
        <style>{`@keyframes zk-task-sidebar-in{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}}.zk-task-sidebar{animation:zk-task-sidebar-in .18s ease-out}@media (prefers-reduced-motion:reduce){.zk-task-sidebar{animation:none}}`}</style>
        <div className="flex items-center gap-6 border-b border-zk-border px-6">
          <button type="button" onClick={() => setTab("details")} aria-pressed={tab === "details"} className={tabClass(tab === "details")}>
            Details
          </button>
          <button type="button" onClick={() => setTab("activity")} aria-pressed={tab === "activity"} className={tabClass(tab === "activity")}>
            Activity <span className="tabular-nums text-zk-muted">{activityCount}</span>
          </button>
          <Link
            href={closeHref}
            scroll={false}
            replace
            aria-label="Close task"
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the sidebar takes focus when it opens, so Esc and Tab work in it
            autoFocus
            className={`ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-zk-muted hover:bg-zk-chip hover:text-zk-text ${focus}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </Link>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{tab === "details" ? details : activity}</div>
      </aside>
    </div>
  );
}
