/**
 * Where each agent's cubicle stands in the 3D office (#1723), in metres on the floor (x right, z towards you). Pure, so
 * the office is laid out the same on every render.
 *
 * Cubicles stand in rows, side by side, sharing their side walls; an aisle runs between rows. Each cubicle is a small
 * room open at the front and right: a back wall and a left wall.
 */

/** A cubicle's footprint: CUBICLE wide and deep. */
export const CUBICLE = 2.6;
/** The aisle between rows. */
export const AISLE = 1.4;
/** At most this many cubicles in a row. */
const MAX_PER_ROW = 6;

export type CubicleSpot = { x: number; z: number; row: number; col: number };

/** How many cubicles stand in a row for `count` agents: wider than deep, like an office floor. */
export function perRow(count: number): number {
  if (count <= 0) return 1;
  return Math.min(MAX_PER_ROW, Math.max(1, Math.ceil(Math.sqrt(count * 1.6))));
}

/** Each agent's cubicle, in the order given, centred on the origin. */
export function layoutCubicles(count: number): CubicleSpot[] {
  const cols = perRow(count);
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = cols * CUBICLE;
  const depth = rows * CUBICLE + (rows - 1) * AISLE;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return {
      row,
      col,
      x: col * CUBICLE + CUBICLE / 2 - width / 2,
      z: row * (CUBICLE + AISLE) + CUBICLE / 2 - depth / 2,
    };
  });
}

/** The floor the cubicles stand on, with a margin around them. */
export function floorSize(count: number): { width: number; depth: number } {
  const cols = perRow(count);
  const rows = Math.max(1, Math.ceil(count / cols));
  return { width: cols * CUBICLE + 4, depth: rows * CUBICLE + (rows - 1) * AISLE + 4 };
}
