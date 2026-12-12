/**
 * The 3D office's floor plan (#1723), in metres: x runs along the back right wall, z along the back left wall, and the
 * camera looks in from the front (large x and z). Pure data, so the office is the same on every render.
 *
 * It is one open floor, not a grid: desks stand in uneven clusters facing different ways, a few low partitions part
 * some of them, and the walls and windows are the building's, along the two far sides. Agents take the desks, the
 * sofas and a few places to stand; the office has room for PLACES of them, and the rest are only in the list.
 */

/** The room: ROOM_W along x, ROOM_D along z. */
export const ROOM_W = 17;
export const ROOM_D = 13;
/** The building's walls, along the two far sides. */
export const WALL_H = 2.7;

const QUARTER = Math.PI / 2;

/** Which way something faces, as a turn about the vertical: at 0 a person looks towards the back right wall (-z). */
export const FACE = { backRight: 0, backLeft: QUARTER, frontLeft: Math.PI, frontRight: -QUARTER, camera: -QUARTER * 1.5 } as const;

/** A desk with its chair: the person sits on the side `rot` turns towards the viewer of the desk; `drawers` is the side its drawer unit is on. */
export type DeskSpot = { x: number; z: number; rot: number; drawers: 1 | -1 };
export const DESKS: DeskSpot[] = [
  { x: 6.0, z: 1.3, rot: FACE.frontRight, drawers: -1 },
  { x: 7.0, z: 4.0, rot: FACE.frontLeft, drawers: 1 },
  { x: 4.2, z: 4.4, rot: FACE.backLeft, drawers: 1 },
  { x: 9.6, z: 3.4, rot: FACE.frontLeft, drawers: -1 },
  { x: 13.75, z: 5.1, rot: FACE.frontRight, drawers: 1 },
  { x: 8.2, z: 6.6, rot: FACE.frontRight, drawers: -1 },
  { x: 5.0, z: 7.0, rot: FACE.frontLeft, drawers: -1 },
  { x: 10.8, z: 6.0, rot: FACE.backRight, drawers: -1 },
  { x: 13.6, z: 7.0, rot: FACE.backRight, drawers: -1 },
  { x: 10.6, z: 9.2, rot: FACE.backLeft, drawers: 1 },
  { x: 12.6, z: 1.3, rot: FACE.frontLeft, drawers: 1 },
];

/** A sofa, its front turned by `rot` (at 0 it faces the front left, +z), with two seats. */
export type SofaSpot = { x: number; z: number; rot: number };
export const SOFAS: SofaSpot[] = [
  { x: 0.75, z: 3.9, rot: QUARTER },
  { x: 2.3, z: 9.25, rot: 0 },
  { x: 4.9, z: 11.0, rot: -QUARTER },
];

/** A place to stand, facing `rot`. */
export type StandSpot = { x: number; z: number; rot: number };
export const STANDS: StandSpot[] = [
  { x: 8.9, z: 5.0, rot: FACE.camera },
  { x: 9.3, z: 1.7, rot: FACE.frontLeft },
  { x: 1.9, z: 7.3, rot: FACE.camera },
  { x: 13.0, z: 11.6, rot: FACE.frontRight },
  { x: 14.0, z: 11.7, rot: FACE.backLeft },
  { x: 15.7, z: 10.5, rot: FACE.backLeft },
  { x: 11.7, z: 4.6, rot: FACE.camera },
];

/** A partition panel from one end to the other (along x or z); `tall` ones wall off a lounge and carry no glass. */
export type PartitionRun = { from: [number, number]; to: [number, number]; tall?: boolean };
export const PARTITIONS: PartitionRun[] = [
  // The cubicles at the right: a spine with two arms.
  { from: [12.45, 3.85], to: [12.45, 8.9] },
  { from: [12.45, 3.85], to: [15.3, 3.85] },
  { from: [12.45, 6.4], to: [15.3, 6.4] },
  // The corner desk in front of them.
  { from: [10.1, 8.2], to: [12.45, 8.2] },
  { from: [10.1, 8.2], to: [10.1, 10.6] },
  // A screen behind the middle desk.
  { from: [9.9, 5.45], to: [11.8, 5.45] },
  // The lounge at the front left.
  { from: [0.1, 8.6], to: [5.5, 8.6], tall: true },
  { from: [5.5, 8.6], to: [5.5, 9.7], tall: true },
];

export type Prop =
  | { kind: "bookshelf" | "tree" | "bin" | "copier" | "cabinet" | "table" | "spareChair" | "coffee"; x: number; z: number; rot?: number }
  | { kind: "rug"; x: number; z: number; w: number; d: number };
export const PROPS: Prop[] = [
  { kind: "rug", x: 2.1, z: 3.9, w: 2.0, d: 3.0 },
  { kind: "rug", x: 2.9, z: 10.9, w: 3.4, d: 2.6 },
  { kind: "table", x: 2.8, z: 10.9 },
  { kind: "bookshelf", x: 2.6, z: 0.3, rot: 0 },
  { kind: "bookshelf", x: 4.4, z: 8.88, rot: 0 },
  { kind: "bookshelf", x: 12.17, z: 7.6, rot: -QUARTER },
  { kind: "bookshelf", x: 10.9, z: 11.3, rot: 0 },
  { kind: "tree", x: 0.65, z: 1.6 },
  { kind: "tree", x: 0.65, z: 6.5 },
  { kind: "tree", x: 16.0, z: 6.0 },
  { kind: "tree", x: 11.9, z: 12.2 },
  { kind: "tree", x: 16.3, z: 0.9 },
  { kind: "cabinet", x: 8.55, z: 0.33, rot: 0 },
  { kind: "cabinet", x: 9.7, z: 0.33, rot: 0 },
  { kind: "cabinet", x: 0.33, z: 7.5, rot: QUARTER },
  { kind: "spareChair", x: 15.2, z: 1.5, rot: FACE.frontLeft },
  { kind: "copier", x: 14.7, z: 10.6, rot: 0 },
  { kind: "bin", x: 6.6, z: 5.5 },
  { kind: "bin", x: 11.95, z: 9.0 },
  { kind: "bin", x: 14.9, z: 4.4 },
  { kind: "coffee", x: 7.85, z: 11.95 },
];

/** Windows along each wall: the centre of each, along the wall. */
export const WINDOWS_BACK_RIGHT = [4.4, 7.4, 11.2, 14.8];
export const WINDOWS_BACK_LEFT = [2.2, 3.95, 5.7, 10.9];

/** Where an agent is in the office. */
export type Place = { kind: "desk"; desk: number } | { kind: "sofa"; sofa: number; seat: 0 | 1 } | { kind: "stand"; stand: number };

/** How many agents the office has room for. */
export const PLACES = DESKS.length + SOFAS.length * 2 + STANDS.length;

/**
 * Where each agent goes, in the order given (null when the office is full): an active one takes a desk, then a sofa;
 * an inactive one stands about, then takes a sofa, then an empty desk.
 */
export function placeAgents(active: boolean[]): (Place | null)[] {
  let desk = 0;
  let seat = 0;
  let stand = 0;
  const takeDesk = (): Place | null => (desk < DESKS.length ? { kind: "desk", desk: desk++ } : null);
  const takeSofa = (): Place | null => {
    if (seat >= SOFAS.length * 2) return null;
    const place: Place = { kind: "sofa", sofa: Math.floor(seat / 2), seat: (seat % 2) as 0 | 1 };
    seat += 1;
    return place;
  };
  const takeStand = (): Place | null => (stand < STANDS.length ? { kind: "stand", stand: stand++ } : null);
  return active.map((isActive) => (isActive ? takeDesk() ?? takeSofa() : takeStand() ?? takeSofa() ?? takeDesk()));
}
