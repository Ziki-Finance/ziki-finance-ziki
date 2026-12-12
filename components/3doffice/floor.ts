import { DESKS, PARTITIONS, PROPS, ROOM_D, ROOM_W, SOFAS } from "./layout";
import { DESK_SEAT_Z } from "./furniture";

/**
 * Where people can walk in the 3D office (#1723): the floor plan (layout.ts) as a grid of small squares, each open or
 * taken by furniture, and the way from one spot to another round what is in between. Pure, so it can be tested.
 */

export type Spot = [x: number, z: number];

const CELL = 0.25;
const COLS = Math.ceil(ROOM_W / CELL);
const ROWS = Math.ceil(ROOM_D / CELL);
/** How much room a body needs round it. */
const BODY = 0.24;

const taken = new Uint8Array(COLS * ROWS);
const cellOf = (v: number) => Math.floor(v / CELL);
const middle = (c: number) => (c + 0.5) * CELL;

/** Takes a box `w` by `d` centred on a spot, turned by `rot` (quarter turns only), and a body's room round it. */
function take(x: number, z: number, w: number, d: number, rot = 0): void {
  const side = Math.abs(Math.sin(rot)) > 0.5;
  const halfW = (side ? d : w) / 2 + BODY;
  const halfD = (side ? w : d) / 2 + BODY;
  for (let row = Math.max(0, cellOf(z - halfD)); row <= Math.min(ROWS - 1, cellOf(z + halfD)); row++) {
    for (let col = Math.max(0, cellOf(x - halfW)); col <= Math.min(COLS - 1, cellOf(x + halfW)); col++) {
      if (Math.abs(middle(col) - x) <= halfW && Math.abs(middle(row) - z) <= halfD) taken[row * COLS + col] = 1;
    }
  }
}
/** A spot `ahead` in front of (local +z) and `across` beside (local +x) something turned by `rot`. */
export function offset(x: number, z: number, rot: number, across: number, ahead: number): Spot {
  return [x + across * Math.cos(rot) + ahead * Math.sin(rot), z - across * Math.sin(rot) + ahead * Math.cos(rot)];
}

// The walls, and a margin at the open edges so nobody walks off the floor.
for (let row = 0; row < ROWS; row++) {
  for (let col = 0; col < COLS; col++) {
    const x = middle(col);
    const z = middle(row);
    if (x < 0.35 || z < 0.35 || x > ROOM_W - 0.3 || z > ROOM_D - 0.3) taken[row * COLS + col] = 1;
  }
}
for (const desk of DESKS) {
  take(desk.x, desk.z, 1.5, 0.75, desk.rot);
  take(...offset(desk.x, desk.z, desk.rot, 0, DESK_SEAT_Z), 0.5, 0.5);
}
// A sofa, and the legs of whoever sits on it.
for (const sofa of SOFAS) take(...offset(sofa.x, sofa.z, sofa.rot, 0, 0.3), 2.35, 1.5, sofa.rot);
for (const run of PARTITIONS) take((run.from[0] + run.to[0]) / 2, (run.from[1] + run.to[1]) / 2, Math.abs(run.to[0] - run.from[0]) + 0.1, Math.abs(run.to[1] - run.from[1]) + 0.1);
for (const prop of PROPS) {
  if (prop.kind === "rug") continue;
  const size: Record<Exclude<typeof prop.kind, "rug">, [number, number]> = {
    coffee: [2.4, 0.68],
    bookshelf: [0.84, 0.36], tree: [0.5, 0.5], bin: [0.34, 0.34], copier: [1.3, 0.75], cabinet: [1.1, 0.46], table: [1.0, 0.6], spareChair: [0.5, 0.5],
  };
  take(prop.kind === "copier" ? prop.x + 0.2 : prop.x, prop.z, ...size[prop.kind], prop.rot ?? 0);
}

/** Whether someone can stand on a spot. */
export function open(x: number, z: number): boolean {
  const col = cellOf(x);
  const row = cellOf(z);
  return col >= 0 && row >= 0 && col < COLS && row < ROWS && !taken[row * COLS + col];
}

/** The open square nearest a spot (itself when open), as a cell number. */
function nearest(x: number, z: number): number {
  const col = Math.min(COLS - 1, Math.max(0, cellOf(x)));
  const row = Math.min(ROWS - 1, Math.max(0, cellOf(z)));
  for (let reach = 0; reach < Math.max(COLS, ROWS); reach++) {
    let best = -1;
    let bestD = Infinity;
    for (let r = row - reach; r <= row + reach; r++) {
      for (let c = col - reach; c <= col + reach; c++) {
        if (r < 0 || c < 0 || r >= ROWS || c >= COLS || taken[r * COLS + c]) continue;
        if (Math.max(Math.abs(r - row), Math.abs(c - col)) !== reach) continue;
        const d = (middle(c) - x) ** 2 + (middle(r) - z) ** 2;
        if (d < bestD) [best, bestD] = [r * COLS + c, d];
      }
    }
    if (best >= 0) return best;
  }
  return 0;
}

/** Whether the straight line between two spots is clear. */
function clear(a: Spot, b: Spot): boolean {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
  for (let i = 0; i <= steps; i++) {
    const k = steps ? i / steps : 0;
    if (!open(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k)) return false;
  }
  return true;
}

const STEPS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * The way from one spot to another, as the corners to walk to in turn, ending on `to` itself; null when there is no
 * way round. Either end may be somewhere taken (a chair, say): the walk goes straight between it and the nearest
 * open square.
 */
export function pathBetween(from: Spot, to: Spot): Spot[] | null {
  const start = nearest(...from);
  const goal = nearest(...to);
  const came = new Int32Array(COLS * ROWS).fill(-1);
  came[start] = start;
  const queue = [start];
  for (let head = 0; head < queue.length && came[goal] < 0; head++) {
    const at = queue[head]!;
    const col = at % COLS;
    const row = (at - col) / COLS;
    for (const [dc, dr] of STEPS) {
      const c = col + dc;
      const r = row + dr;
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS) continue;
      const next = r * COLS + c;
      // A diagonal step may not cut a corner.
      if (taken[next] || came[next] >= 0 || (dc && dr && (taken[row * COLS + c] || taken[r * COLS + col]))) continue;
      came[next] = at;
      queue.push(next);
    }
  }
  if (came[goal] < 0) return null;
  const cells: Spot[] = [];
  for (let at = goal; ; at = came[at]!) {
    cells.unshift([middle(at % COLS), middle(Math.floor(at / COLS))]);
    if (at === start) break;
  }
  // Pull the string tight: skip every corner the walker can see past.
  const corners: Spot[] = [];
  let anchor = cells[0]!;
  for (let i = 1; i < cells.length; i++) {
    const ahead = cells[i + 1];
    if (!ahead || !clear(anchor, ahead)) {
      corners.push(cells[i]!);
      anchor = cells[i]!;
    }
  }
  if (cells.length === 1 || !open(...from)) corners.unshift(cells[0]!);
  corners.push(to);
  return corners;
}

/** A random open spot at least `apart` from each of `others` (and a step clear of the furniture), or null if none turns up. */
export function randomSpot(others: Spot[], apart = 1): Spot | null {
  for (let tries = 0; tries < 40; tries++) {
    const x = 0.6 + Math.random() * (ROOM_W - 1.2);
    const z = 0.6 + Math.random() * (ROOM_D - 1.2);
    if (![[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]].every(([dx, dz]) => open(x + dx!, z + dz!))) continue;
    if (others.every(([ox, oz]) => Math.hypot(ox - x, oz - z) >= apart)) return [x, z];
  }
  return null;
}
