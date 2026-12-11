"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * A span as the face says it, in its two largest units: "45 seconds", "2 minutes", "11 hours, 2 minutes",
 * "3 days, 4 hours". A zero second unit is left out ("2 hours").
 */
export function clockSpan(ms: number): { count: number; unit: string }[] {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const part = (count: number, unit: string) => ({ count, unit: count === 1 ? unit : `${unit}s` });
  const pair = (big: number, bigUnit: string, small: number, smallUnit: string) =>
    small > 0 ? [part(big, bigUnit), part(small, smallUnit)] : [part(big, bigUnit)];
  if (seconds < 60) return [part(seconds, "second")];
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return [part(minutes, "minute")];
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return pair(hours, "hour", minutes % 60, "minute");
  return pair(Math.floor(hours / 24), "day", hours % 24, "hour");
}

/**
 * The Clock card's face (#claims): how long the issue has been where it is, in words ("2 hours"), and one line
 * naming where that is ("Open for claim"). It ticks every second, and reloads the page a moment after `refreshAt`
 * (the next clock milestone), so what Ziki did then shows.
 */
export function ClockFace({
  since,
  caption,
  tone = "plain",
  refreshAt = null,
  small = false,
}: {
  /** Small text on one line ("27 days, 8 hours"), as on the Status timeline; the caption is its tooltip. */
  small?: boolean;
  /** ISO time it counts up from. */
  since: string;
  caption: string;
  tone?: "plain" | "warn";
  refreshAt?: string | null;
}) {
  // 0 until mounted: the server HTML shows a dash, not the server's guess at the time.
  const [now, setNow] = useState(0);
  useEffect(() => {
    const first = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  const router = useRouter();
  useEffect(() => {
    if (!refreshAt) return;
    const timeout = window.setTimeout(() => router.refresh(), Math.max(1000, new Date(refreshAt).getTime() - Date.now() + 2000));
    return () => window.clearTimeout(timeout);
  }, [refreshAt, router]);

  const span = now > 0 ? clockSpan(now - new Date(since).getTime()) : null;
  const warn = tone === "warn";

  if (small) {
    return (
      <span data-testid="clock-face" role="timer" aria-live="off" title={caption} className={`whitespace-nowrap text-[12px] font-medium tabular-nums ${warn ? "text-zk-warn-fg" : "text-zk-muted"}`}>
        {span ? span.map(({ count, unit }) => `${count} ${unit}`).join(", ") : "–"}
        <span className="sr-only">: {caption}</span>
      </span>
    );
  }

  return (
    <div data-testid="clock-face" className="flex flex-col items-center gap-1 py-1">
      <span
        className={`flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-1 font-bold leading-none ${warn ? "text-zk-warn-fg" : "text-zk-text"}`}
        role="timer"
        aria-live="off"
      >
        {span
          ? span.map(({ count, unit }, index) => (
              <span key={unit} className="flex items-baseline gap-1">
                <span className="font-mono text-[30px] tabular-nums tracking-tight">{count}</span>
                <span className="text-base">
                  {unit}
                  {index < span.length - 1 ? "," : ""}
                </span>
              </span>
            ))
          : <span className="font-mono text-[30px]">–</span>}
      </span>
      <span className={`text-center text-xs font-medium ${warn ? "text-zk-warn-fg" : "text-zk-muted"}`}>{caption}</span>
    </div>
  );
}
