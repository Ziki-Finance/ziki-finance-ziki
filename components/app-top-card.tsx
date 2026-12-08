import type { ReactNode } from "react";
import { TILE_TONES, toneForName } from "@/lib/pill-tones";

/**
 * The gray card at the top of Your App's Overview and of Marketing (#app-card): the app's letter tile and name at the
 * left, and at the right where it runs with the share and settings icons. Both sides keep one look.
 */
export function AppTopCard({ appName, title, actions }: {
  appName: string;
  /** The name beside the tile: the project switcher for members, plain text otherwise. */
  title: ReactNode;
  /** At the right: the site's address, then the icons. */
  actions: ReactNode;
}) {
  return (
    <section aria-label="Your app" className="mx-auto mb-4 flex w-full max-w-[920px] flex-wrap items-center justify-between gap-3 rounded-xl border border-zk-border bg-zk-text/[0.045] px-5 py-4">
      <div className="flex min-w-0 items-center gap-3.5">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-[16px] font-semibold shadow-none" style={TILE_TONES[toneForName(appName)]}>
          {appName.charAt(0).toUpperCase()}
        </span>
        {title}
      </div>
      <div className="flex items-center gap-2">{actions}</div>
    </section>
  );
}
