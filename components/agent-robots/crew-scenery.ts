import type * as Pixi from "pixi.js";

/**
 * What stands behind the crew in the bar (#dock-others): very faint, nearly white clouds high up, drifting slowly from left to right on the bar's own
 * white, the far ones smaller, fainter and slower, so the crew in front have some depth. Flat colours, no outlines,
 * like the crew.
 *
 * Pixi is passed in (the page loads it only in the browser). Sizes are in drawing units.
 */
export type Scenery = {
  back: Pixi.Container;
  /** Where the crew's feet go. */
  floor: number;
  /** Moves the clouds on by `dt` seconds. */
  drift: (dt: number) => void;
};

const COLOURS = {
  cloud: 0xf6fafe,
  cloudShade: 0xeef5fc,
} as const;

/** A cloud's speed (units a second), size and faintness by how far away it is. */
const FAR = { speed: 1.6, alpha: 0.7 } as const;
const NEAR = { speed: 3.5, alpha: 0.95 } as const;

export function buildScenery(P: typeof Pixi, width: number, height: number): Scenery {
  const floor = height - 2;

  // The back: the clouds, on nothing but the bar's own white.
  const back = new P.Container();

  /** A puffy cloud `w` wide: a flat bottom with round puffs on top, a little shade along its base. */
  const cloud = (w: number) => {
    const h = w * 0.34;
    return new P.Graphics()
      .roundRect(-w / 2, -h * 0.5, w, h * 0.5, h * 0.25).fill(COLOURS.cloudShade)
      .roundRect(-w / 2, -h * 0.62, w, h * 0.48, h * 0.24).fill(COLOURS.cloud)
      .circle(-w * 0.2, -h * 0.6, h * 0.42).fill(COLOURS.cloud)
      .circle(w * 0.06, -h * 0.78, h * 0.58).fill(COLOURS.cloud)
      .circle(w * 0.3, -h * 0.55, h * 0.38).fill(COLOURS.cloud);
  };
  const clouds = [
    // [where across (share of the width), height (share), width, depth]
    [0.12, 0.04, 20, FAR],
    [0.55, 0, 24, FAR],
    [0.88, 0.08, 18, FAR],
    [0.32, 0.12, 40, NEAR],
    [0.8, 0.16, 34, NEAR],
  ].map(([across, up, w, depth]) => {
    const g = cloud(w as number);
    const { speed, alpha } = depth as typeof FAR | typeof NEAR;
    g.alpha = alpha;
    g.position.set((across as number) * width, (up as number) * height + (w as number) * 0.3);
    back.addChild(g);
    return { g, w: w as number, speed };
  });

  const drift = (dt: number) => {
    for (const c of clouds) {
      c.g.x += c.speed * dt;
      // Gone off the right, it comes back in from the left.
      if (c.g.x > width + c.w) c.g.x = -c.w;
    }
  };

  return { back, floor, drift };
}
