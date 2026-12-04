import { describe, expect, it } from "vitest";
import { weeklyPace } from "@/lib/coins/weekly-pace";

describe("weeklyPace", () => {
  it("is on track once earned meets the goal", () => {
    const p = weeklyPace(6000, 5000);
    expect(p.state).toBe("on-track");
    expect(p.detail).toContain("1,000 Ziks");
  });
  it("is short otherwise and names the gap", () => {
    const p = weeklyPace(1000, 5000);
    expect(p.state).toBe("short");
    expect(p.headline).toBe("Short by 4,000 Ziks");
  });
  it("never overflows the bar and tolerates bad input", () => {
    const p = weeklyPace(100, 5);
    expect(p.earnedPct).toBeLessThanOrEqual(100);
    const q = weeklyPace(NaN, 0);
    expect(q.earned).toBe(0);
    expect(q.target).toBe(1);
  });
});
