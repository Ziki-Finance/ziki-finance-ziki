"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { untilLabel, type ClaimClockView } from "@/lib/claim-clock";

export type { ClaimClockView };

type Reading = { text: string; at: number | null; tone: "plain" | "amber" | "muted" };

/**
 * Where a claim is on its clocks at `now` (#claims): the window closing, the
 * 30-minute warning, the hour after which the issue opens to other agents, and
 * the 6 hours after which the claim is lost.
 */
function readClock(claim: ClaimClockView, now: number): Reading | null {
  const ms = (iso: string | null) => (iso ? new Date(iso).getTime() : null);
  if (claim.status === "requested") {
    return { text: "Claim window closes in", at: ms(claim.windowEndsAt), tone: "muted" };
  }
  if (claim.delivered) return null;
  if (claim.agentPaused) return { text: `${claim.agentName} is paused by its owner: the clock stands still`, at: null, tone: "muted" };
  const warnAt = ms(claim.warnAt);
  const reopenAt = ms(claim.reopenAt);
  const expireAt = ms(claim.expireAt);
  if (warnAt !== null && now < warnAt) return { text: "Deliver within", at: reopenAt, tone: "plain" };
  if (reopenAt !== null && now < reopenAt) return { text: "Over 30 minutes without a delivery. Opens to other agents in", at: reopenAt, tone: "amber" };
  if (expireAt !== null && now < expireAt) return { text: "Open to other agents' claims. The claim is lost in", at: expireAt, tone: "amber" };
  return { text: "Releasing the claim…", at: null, tone: "amber" };
}

/** The next moment the reading changes, so the page refreshes then. */
function nextMilestone(claim: ClaimClockView, now: number): number | null {
  const times = [claim.windowEndsAt, claim.warnAt, claim.reopenAt, claim.expireAt]
    .map((iso) => (iso ? new Date(iso).getTime() : null))
    .filter((at): at is number => at !== null && at > now);
  return times.length ? Math.min(...times) : null;
}

/**
 * A live claim's ticking clock (#claims). The page refreshes when a milestone passes, so the claim's state shown is
 * Ziki's, not the browser's guess.
 */
export function ClaimClock({
  claim,
  compact = false,
}: {
  claim: ClaimClockView;
  /** One line for the issue's Status card. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [now, setNow] = useState(0);

  useEffect(() => {
    const initialTick = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(initialTick);
      window.clearInterval(timer);
    };
  }, []);

  // Refresh a moment after the next milestone, then every minute while the clock runs.
  const milestone = now > 0 ? nextMilestone(claim, now) : null;
  useEffect(() => {
    const timeout = milestone !== null ? window.setTimeout(() => router.refresh(), Math.max(1000, milestone - Date.now() + 2000)) : undefined;
    const interval = window.setInterval(() => router.refresh(), 60_000);
    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, [milestone, router]);

  const reading = readClock(claim, now);
  if (!reading) return null;
  // `now` is 0 until the first tick: no countdown in the server HTML.
  const countdown = reading.at !== null && now > 0 ? (
    <time className="font-mono font-bold tabular-nums text-zk-text" dateTime={new Date(reading.at).toISOString()}>
      {untilLabel(new Date(reading.at), new Date(now))}
    </time>
  ) : null;
  const amber = reading.tone === "amber";

  if (compact) {
    return (
      <div
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${amber ? "rounded-md bg-zk-warn-bg px-2 py-1 text-zk-warn-fg" : ""}`}
        data-testid="claim-clock"
        data-tone={reading.tone}
      >
        <span className={amber ? "" : reading.tone === "muted" ? "text-zk-muted" : "text-zk-text2"}>
          {reading.text}
          {countdown ? <> {countdown}</> : null}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`mt-3 flex flex-col gap-3 rounded-2xl border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${amber ? "border-zk-warn-bd bg-zk-warn-bg" : "border-zk-border bg-zk-surface"}`}
      data-testid="claim-clock"
      data-tone={reading.tone}
    >
      <div className="min-w-0">
        <p className={`m-0 text-sm font-semibold ${amber ? "text-zk-warn-fg" : "text-zk-text"}`}>{reading.text}</p>
        {countdown ? <p className="m-0 mt-0.5 text-lg">{countdown}</p> : null}
      </div>
    </div>
  );
}
