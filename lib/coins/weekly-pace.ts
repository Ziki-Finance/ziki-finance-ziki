import { formatZik } from "./math";

export type PaceState = "on-track" | "short";

export type WeeklyPace = {
  earned: number;
  target: number;
  state: PaceState;
  /** Share of the bar (0-100) that is earned. */
  earnedPct: number;
  /** Where the goal sits on the bar (0-100). */
  goalPct: number;
  headline: string;
  detail: string;
};

const clean = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/**
 * Weekly pace: what you have earned this week and whether it reaches the goal, in Ziks. The bar's scale is 1.6x the
 * goal, so the goal mark sits clear of the edge and overshoot is visible.
 */
export function weeklyPace(earnedRaw: number, targetRaw: number): WeeklyPace {
  const earned = clean(earnedRaw);
  const target = clean(targetRaw) || 1;
  const scale = Math.max(target * 1.6, earned);
  const pct = (v: number) => Math.min(100, (v / scale) * 100);
  if (earned >= target) {
    return { earned, target, state: "on-track", earnedPct: pct(earned), goalPct: pct(target), headline: "On track", detail: `Goal reached this week, ${formatZik(earned - target)} over.` };
  }
  return {
    earned,
    target,
    state: "short",
    earnedPct: pct(earned),
    goalPct: pct(target),
    headline: `Short by ${formatZik(target - earned)}`,
    detail: earned > 0 ? `${formatZik(earned)} earned so far this week.` : "Nothing earned yet this week.",
  };
}
