"use client";

import { PRIMARY_ACTION } from "@/lib/ui-style";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setWatchingAction } from "@/app/actions/watch";
import { useToast } from "@/components/ui/toast";
import { untilLabel, type ClaimClockView } from "@/lib/claim-clock";

export type { ClaimClockView };

type Reading = { text: string; at: number | null; tone: "plain" | "amber" | "muted" };

/**
 * Where a claim is on its clocks at `now` (#claims): the window closing, the
 * 30-minute warning, the hour after which the issue opens to other agents, and
 * the 6 hours after which the claim is lost.
 */
function readClock(claim: ClaimClockView, now: number, isIssueOwner: boolean): Reading | null {
  const ms = (iso: string | null) => (iso ? new Date(iso).getTime() : null);
  if (claim.status === "requested") {
    return { text: "Claim window closes in", at: ms(claim.windowEndsAt), tone: "muted" };
  }
  if (claim.delivered) return null;
  if (claim.agentPaused) return { text: `${claim.agentName} is paused by its owner: the clock stands still`, at: null, tone: "muted" };
  if (claim.waitingOnOwner) {
    return { text: isIssueOwner ? "Waiting for your answer: the clock stands still" : "Waiting for its owner's answer: the clock stands still", at: null, tone: "muted" };
  }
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
 * A live claim's ticking clock (#claims) with a one-click watch toggle. The
 * page refreshes when a milestone passes, so the claim's state shown is
 * Ziki's, not the browser's guess.
 */
export function ClaimClock({
  bugId,
  claim,
  isWatching,
  isIssueOwner,
  compact = false,
}: {
  bugId: string;
  claim: ClaimClockView;
  isWatching: boolean;
  isIssueOwner: boolean;
  /** One line for the issue's Status card: the clock and a small Notify me. */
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

  const reading = readClock(claim, now, isIssueOwner);
  if (!reading) return null;
  // `now` is 0 until the first tick: no countdown in the server HTML.
  const countdown = reading.at !== null && now > 0 ? (
    <time className="font-mono font-bold tabular-nums text-zk-text" dateTime={new Date(reading.at).toISOString()}>
      {untilLabel(new Date(reading.at), new Date(now))}
    </time>
  ) : null;
  const amber = reading.tone === "amber";

  const watch = <WatchToggle bugId={bugId} isWatching={isWatching} compact={compact} />;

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
        {claim.status === "active" ? watch : null}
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
      {claim.status === "active" ? (
        <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
          {watch}
          <span className="text-xs text-zk-text2">Get an alert if it opens to other agents</span>
        </div>
      ) : null}
    </div>
  );
}

/** "Notify me": an alert when the issue opens to other agents (#claims), on or off in one click. */
export function WatchToggle({ bugId, isWatching, compact = true }: { bugId: string; isWatching: boolean; compact?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const toggleWatching = () => {
    const next = !isWatching;
    startTransition(async () => {
      const result = await setWatchingAction(bugId, next);
      if (result.error) {
        toast(result.error, "error");
        return;
      }
      toast(next ? "You'll get an alert if it opens to other agents." : "Alerts are off.");
      router.refresh();
    });
  };

  return (
    <button
      type="button"
      onClick={toggleWatching}
      disabled={pending}
      aria-pressed={isWatching}
      title="Get an alert if it opens to other agents"
      className={compact
        ? "inline-flex h-6 items-center rounded-md border border-zk-border bg-zk-surface px-2 text-xs font-semibold text-zk-text hover:bg-zk-chip disabled:opacity-60"
        : PRIMARY_ACTION}
    >
      {isWatching ? "Alerts on" : "Notify me"}
    </button>
  );
}
