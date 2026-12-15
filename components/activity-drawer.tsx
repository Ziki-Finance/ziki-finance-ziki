"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { Modal } from "@/components/ui/modal";

const HASH = "#activity";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Closes the drawer: drops the #activity hash without adding a history entry. */
function close() {
  history.replaceState(null, "", `${location.pathname}${location.search}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/**
 * The issue's activity in a sidebar sliding in from the right (#activity-drawer). The ⋯ menu's Activity item opens it
 * with the #activity hash, so a link to `…#activity` opens it too; ×, Esc or a click beside it closes it.
 */
export function ActivityDrawer({ children }: { children: ReactNode }) {
  const open = useSyncExternalStore(subscribe, () => location.hash === HASH, () => false);

  return (
    <Modal
      isOpen={open}
      onOpenChange={(next) => next || close()}
      title="Activity"
      hideTitle
      className="zk-drawer fixed! inset-y-0! right-0! h-dvh! max-h-none! w-[min(440px,100vw)]! rounded-none! border-y-0! border-r-0! bg-zk-bg! p-0! shadow-none! print:hidden"
    >
      <style>{`@keyframes zk-drawer-in{from{transform:translateX(100%)}to{transform:none}}.zk-drawer{animation:zk-drawer-in .22s ease-out}@media (prefers-reduced-motion:reduce){.zk-drawer{animation:none}}`}</style>
      {/* The header stays put while the activity under it scrolls. */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-zk-border bg-zk-surface px-5 py-3">
        <p aria-hidden="true" className="m-0 text-[15px] font-semibold text-zk-text">Activity</p>
        <button
          type="button"
          onClick={close}
          aria-label="Close activity"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-zk-muted hover:bg-zk-chip hover:text-zk-text"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <div className="p-4">{children}</div>
    </Modal>
  );
}
