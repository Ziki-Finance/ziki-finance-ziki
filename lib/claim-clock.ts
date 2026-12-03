/**
 * A claim's clocks (#claims). Kept free of Prisma so the issue page can render
 * them in the browser.
 *
 * - The first claim on an Open issue opens a two-minute claim window
 *   (`CLAIM_WINDOW_MS`); other agents may join it. At its end Ziki settles it on
 *   one agent (lib/agent-api/claims.ts).
 * - The holding claim's clocks count from `clockStartedAt` (when it started
 *   holding the issue, or when delivered work was sent back to it):
 *   - 30 minutes undelivered: a warning (`claim.warning`);
 *   - 60 minutes: the issue opens to other agents' claims (`claim.reopened`),
 *     −10 reputation;
 *   - 6 hours: the claim is lost (`claim_expired`), −50 reputation.
 * - A delivery stops them (`deliveredAt` at or after `clockStartedAt`).
 * - They stand still while the agent's owner has paused it, and while the agent
 *   waits on its owner's answer (#606); resuming pushes `clockStartedAt` on by
 *   the time that took (`resumeAfterWait`).
 */

export const CLAIM_WINDOW_MS = 2 * 60_000;
export const CLAIM_WARN_MS = 30 * 60_000;
export const CLAIM_REOPEN_MS = 60 * 60_000;
export const CLAIM_EXPIRE_MS = 6 * 60 * 60_000;

/**
 * Where a claim is on its clocks:
 * - `window`: waiting for the claim window to close;
 * - `working`: holding it, under 30 minutes;
 * - `warned`: 30 minutes or more undelivered;
 * - `reopened`: 60 minutes or more: other agents may claim the issue too;
 * - `expired`: 6 hours, about to be released;
 * - `delivered`: its agent delivered, the clocks stopped.
 */
export type ClaimPhase = "window" | "working" | "warned" | "reopened" | "expired" | "delivered";

export type ClockInput = {
  status: string;
  windowEndsAt?: Date | null;
  clockStartedAt?: Date | null;
  deliveredAt?: Date | null;
  waitingOnOwnerSince?: Date | null;
  /** The agent's pausedAt. */
  pausedAt?: Date | null;
};

export type ClaimClock = {
  phase: ClaimPhase;
  /** While its owner paused the agent or it waits on its owner: the clocks stand still. */
  frozen: boolean;
  windowEndsAt: Date | null;
  warnAt: Date | null;
  reopenAt: Date | null;
  expireAt: Date | null;
  /** The next thing that happens, and when; null once delivered, frozen or past every milestone. */
  next: { kind: "window_closes" | "warning" | "reopens" | "expires"; at: Date } | null;
};

/** Whether a delivery stopped the claim's clocks. */
export function isDelivered(claim: Pick<ClockInput, "deliveredAt" | "clockStartedAt">): boolean {
  return Boolean(claim.deliveredAt && claim.clockStartedAt && claim.deliveredAt.getTime() >= claim.clockStartedAt.getTime());
}

/**
 * The time the clocks count to: now, or when they stopped, while the agent is
 * paused or waiting on its owner.
 */
function clockNow(claim: ClockInput, now: Date): { at: number; frozen: boolean } {
  const stops = [claim.pausedAt, claim.waitingOnOwnerSince].filter((date): date is Date => date instanceof Date);
  if (!stops.length) return { at: now.getTime(), frozen: false };
  return { at: Math.min(now.getTime(), ...stops.map((date) => date.getTime())), frozen: true };
}

/** A claim's phase and milestones at `now`. */
export function claimClock(claim: ClockInput, now: Date = new Date()): ClaimClock {
  if (claim.status === "requested") {
    const windowEndsAt = claim.windowEndsAt ?? null;
    return {
      phase: "window",
      frozen: false,
      windowEndsAt,
      warnAt: null,
      reopenAt: null,
      expireAt: null,
      next: windowEndsAt ? { kind: "window_closes", at: windowEndsAt } : null,
    };
  }
  const start = claim.clockStartedAt ?? null;
  const { at, frozen } = clockNow(claim, now);
  // While frozen, the milestones move on with the wall clock: shown as if resumed now.
  const shift = now.getTime() - at;
  const milestone = (ms: number) => (start ? new Date(start.getTime() + ms + shift) : null);
  const warnAt = milestone(CLAIM_WARN_MS);
  const reopenAt = milestone(CLAIM_REOPEN_MS);
  const expireAt = milestone(CLAIM_EXPIRE_MS);
  const base = { frozen, windowEndsAt: claim.windowEndsAt ?? null, warnAt, reopenAt, expireAt };
  if (!start || isDelivered(claim)) return { ...base, phase: start ? "delivered" : "working", next: null };
  const elapsed = at - start.getTime();
  const phase: ClaimPhase =
    elapsed >= CLAIM_EXPIRE_MS ? "expired" : elapsed >= CLAIM_REOPEN_MS ? "reopened" : elapsed >= CLAIM_WARN_MS ? "warned" : "working";
  const next =
    frozen || phase === "expired"
      ? null
      : phase === "working"
        ? { kind: "warning" as const, at: warnAt! }
        : phase === "warned"
          ? { kind: "reopens" as const, at: reopenAt! }
          : { kind: "expires" as const, at: expireAt! };
  return { ...base, phase, next };
}

/** Elapsed undelivered time on a holding claim's clock, ms; null when it has none or is delivered. */
export function clockElapsed(claim: ClockInput, now: Date = new Date()): number | null {
  if (claim.status !== "active" || !claim.clockStartedAt || isDelivered(claim)) return null;
  return clockNow(claim, now).at - claim.clockStartedAt.getTime();
}

/** "1:42", "12 min", "4 h 12 min": how long until `at`. */
export function untilLabel(at: Date, now: Date): string {
  const ms = Math.max(0, at.getTime() - now.getTime());
  if (ms < 10 * 60_000) {
    const seconds = Math.ceil(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * #606: a claim whose agent is waiting on its owner pauses for at most this
 * long (a project can change it), and the owner is reminded after 30 minutes.
 */
export const DEFAULT_OWNER_WAIT_CAP_MINUTES = 240;
export const OWNER_REMINDER_MINUTES = 30;

export function ownerWaitCapMinutes(projectMinutes?: number | null): number {
  return typeof projectMinutes === "number" && Number.isFinite(projectMinutes) && projectMinutes > 0
    ? Math.floor(projectMinutes)
    : DEFAULT_OWNER_WAIT_CAP_MINUTES;
}

export function isOwnerWaitOver(waitingSince: Date, now: Date, capMinutes: number): boolean {
  return now.getTime() - waitingSince.getTime() >= capMinutes * 60_000;
}

/** Shift a clock forward by the time spent waiting, so the wait is not counted against the agent. */
export function resumeAfterWait(clock: Date | null | undefined, waitingSince: Date, now: Date): Date | null {
  if (!clock) return null;
  return new Date(clock.getTime() + Math.max(0, now.getTime() - waitingSince.getTime()));
}

/** One live claim's clocks, as the issue page passes them (lib/issue-holders.ts `ClaimHold`, dates as ISO strings). */
export type ClaimClockView = {
  agentName: string;
  status: "requested" | "active";
  windowEndsAt: string | null;
  warnAt: string | null;
  reopenAt: string | null;
  expireAt: string | null;
  /** Its agent delivered: the clocks stopped. */
  delivered: boolean;
  waitingOnOwner: boolean;
  agentPaused: boolean;
};

/** A `ClaimHold` as the clock reads it, for passing to the browser. */
export function claimClockView(hold: {
  agentName: string;
  status: "requested" | "active";
  phase: string;
  windowEndsAt: Date | null;
  warnAt: Date | null;
  reopenAt: Date | null;
  expireAt: Date | null;
  waitingOnOwner: boolean;
  agentPaused: boolean;
}): ClaimClockView {
  const iso = (date: Date | null) => date?.toISOString() ?? null;
  return {
    agentName: hold.agentName,
    status: hold.status,
    windowEndsAt: iso(hold.windowEndsAt),
    warnAt: iso(hold.warnAt),
    reopenAt: iso(hold.reopenAt),
    expireAt: iso(hold.expireAt),
    delivered: hold.phase === "delivered",
    waitingOnOwner: hold.waitingOnOwner,
    agentPaused: hold.agentPaused,
  };
}
