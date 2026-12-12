import type * as T from "three";
import type { CrewColours } from "@/components/agent-robots/crew-rig";

/**
 * The 3D office's furniture and people (#1723), each built from a few boxes and cylinders. Everything is made facing
 * the back right wall (-z): a desk's sitter is on its +z side, looking -z.
 */

type Vec = [number, number, number];
type Finish = "lit" | "glow" | "glass";

/** Shared shapes and paints, so a whole office is a few geometries and materials. */
export type Kit = {
  THREE: typeof T;
  block: (parent: T.Object3D, size: Vec, at: Vec, color: number, finish?: Finish) => T.Mesh;
  tube: (parent: T.Object3D, radius: [number, number], height: number, at: Vec, color: number, sides?: number) => T.Mesh;
  ball: (parent: T.Object3D, radius: number, at: Vec, color: number) => T.Mesh;
  dispose: () => void;
};

export function makeKit(THREE: typeof T): Kit {
  const geometries = new Map<string, T.BufferGeometry>();
  const materials = new Map<string, T.Material>();
  const shape = (key: string, make: () => T.BufferGeometry) => {
    let found = geometries.get(key);
    if (!found) geometries.set(key, (found = make()));
    return found;
  };
  const paint = (color: number, finish: Finish) => {
    const key = `${color}:${finish}`;
    let found = materials.get(key);
    if (!found) {
      found =
        finish === "glow"
          ? new THREE.MeshBasicMaterial({ color })
          : finish === "glass"
            ? new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.5 })
            : new THREE.MeshLambertMaterial({ color });
      materials.set(key, found);
    }
    return found;
  };
  const add = (parent: T.Object3D, geometry: T.BufferGeometry, at: Vec, color: number, finish: Finish) => {
    const mesh = new THREE.Mesh(geometry, paint(color, finish));
    mesh.position.set(...at);
    mesh.castShadow = finish === "lit";
    mesh.receiveShadow = finish === "lit";
    parent.add(mesh);
    return mesh;
  };
  return {
    THREE,
    block: (parent, size, at, color, finish = "lit") => add(parent, shape(`b${size.join(":")}`, () => new THREE.BoxGeometry(...size)), at, color, finish),
    tube: (parent, [top, bottom], height, at, color, sides = 12) =>
      add(parent, shape(`c${top}:${bottom}:${height}:${sides}`, () => new THREE.CylinderGeometry(top, bottom, height, sides)), at, color, "lit"),
    ball: (parent, radius, at, color) => add(parent, shape(`s${radius}`, () => new THREE.IcosahedronGeometry(radius, 1)), at, color, "lit"),
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/** A number from 0 to 1 that is always the same for the same seed: what makes each desk a little different. */
export function chance(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 4.1414) * 43758.5453;
  return x - Math.floor(x);
}

const CREAM = 0xf0eadb;
const CREAM_SIDE = 0xddd5c2;
const CREAM_LINE = 0xb9b09b;
const CHAIR_BLUE = 0x2f5fc4;
const CHAIR_GREY = 0x6d7480;
const SHELF_BLUE = 0x7ea3ea;
const BOOKS = [0x8f6fd8, 0xe9963a, 0xd84a4a, 0x4aa3d8, 0x5fb85f, 0xf2f2f2, 0xe7c04a];

/** Where a desk's sitter is, from the desk's middle. */
export const DESK_SEAT_Z = 0.66;

/**
 * A cream desk: a top on a drawer unit at one side and a panel at the other, with a monitor, a keyboard and a few
 * things that differ from desk to desk. `on` lights its screen.
 */
export function desk(kit: Kit, { drawers, seed, on }: { drawers: 1 | -1; seed: number; on: boolean }): T.Group {
  const { THREE, block, tube } = kit;
  const g = new THREE.Group();
  block(g, [1.5, 0.05, 0.75], [0, 0.74, 0], CREAM);
  block(g, [0.05, 0.715, 0.7], [-drawers * 0.72, 0.3575, 0], CREAM_SIDE);
  block(g, [1.0, 0.4, 0.03], [-drawers * 0.22, 0.5, -0.33], CREAM_SIDE);
  // The drawer unit: three drawers, each with its handle, facing the sitter.
  block(g, [0.46, 0.7, 0.68], [drawers * 0.5, 0.36, 0], CREAM_SIDE);
  for (const y of [0.16, 0.38, 0.58]) {
    block(g, [0.4, 0.012, 0.012], [drawers * 0.5, y + 0.1, 0.342], CREAM_LINE);
    block(g, [0.12, 0.025, 0.02], [drawers * 0.5, y, 0.348], CREAM_LINE);
  }
  // The monitor, off to the side away from the drawers: a boxy one or a flat one.
  const mx = -drawers * (0.12 + chance(seed) * 0.15);
  const screen = on ? (chance(seed + 5) > 0.5 ? 0x4f8ff0 : 0xe8f1ff) : 0x39414f;
  if (chance(seed + 1) > 0.45) {
    block(g, [0.26, 0.05, 0.26], [mx, 0.79, -0.14], 0xc9ccd1);
    block(g, [0.46, 0.4, 0.38], [mx, 1.01, -0.14], 0xdcdee2);
    block(g, [0.38, 0.3, 0.012], [mx, 1.02, 0.052], screen, "glow");
  } else {
    block(g, [0.2, 0.03, 0.16], [mx, 0.78, -0.18], 0x9aa1ab);
    block(g, [0.05, 0.14, 0.04], [mx, 0.86, -0.2], 0x9aa1ab);
    block(g, [0.56, 0.36, 0.04], [mx, 1.08, -0.18], 0xc9ccd1);
    block(g, [0.5, 0.3, 0.012], [mx, 1.08, -0.155], screen, "glow");
  }
  block(g, [0.42, 0.02, 0.15], [mx, 0.775, 0.2], 0xf7f7f4);
  block(g, [0.07, 0.02, 0.1], [mx + 0.3 * drawers, 0.775, 0.22], 0xf7f7f4);
  // On the drawer side: a paper tray, a mug, and sometimes a box, a plant or a stack of paper.
  if (chance(seed + 2) > 0.3) {
    block(g, [0.3, 0.05, 0.24], [drawers * 0.5, 0.79, -0.18], 0x6d8fd6);
    block(g, [0.26, 0.02, 0.2], [drawers * 0.5, 0.825, -0.18], 0xffffff);
  }
  if (chance(seed + 3) > 0.35) tube(g, [0.04, 0.04], 0.09, [drawers * 0.42, 0.81, 0.18], [0xd84a4a, 0x4fae5a, 0xffffff][Math.floor(chance(seed + 4) * 3)] ?? 0xd84a4a);
  const extra = chance(seed + 6);
  if (extra > 0.75) {
    block(g, [0.26, 0.2, 0.22], [-drawers * 0.56, 0.865, -0.2], 0xd9a45a);
  } else if (extra > 0.5) {
    tube(g, [0.05, 0.04], 0.07, [-drawers * 0.58, 0.8, -0.24], 0xc8643c);
    kit.ball(g, 0.07, [-drawers * 0.58, 0.9, -0.24], 0x3aa648);
  } else if (extra > 0.3) {
    block(g, [0.24, 0.1, 0.3], [-drawers * 0.56, 0.815, -0.12], 0xffffff);
  }
  return g;
}

/** An office chair: a seat and back on a pole and a five-armed base. Its sitter looks -z. */
export function chair(kit: Kit, blue: boolean): T.Group {
  const { THREE, block, tube } = kit;
  const g = new THREE.Group();
  const cloth = blue ? CHAIR_BLUE : CHAIR_GREY;
  block(g, [0.46, 0.08, 0.44], [0, 0.45, 0], CHAIR_BLUE);
  block(g, [0.42, 0.5, 0.07], [0, 0.86, 0.23], cloth);
  block(g, [0.05, 0.2, 0.04], [0, 0.56, 0.24], 0x4b5260);
  tube(g, [0.03, 0.03], 0.32, [0, 0.26, 0], 0x8a909a);
  for (let i = 0; i < 5; i++) {
    const arm = block(g, [0.05, 0.035, 0.3], [0, 0.06, 0], 0x8a909a);
    const a = (i / 5) * Math.PI * 2;
    arm.position.set(Math.sin(a) * 0.14, 0.06, Math.cos(a) * 0.14);
    arm.rotation.y = a;
  }
  return g;
}

/**
 * A partition `length` long, running along x from its start: a beige panel on feet with a strip of blue glass along
 * its top. A tall one walls off a lounge: no glass, and things pinned to it.
 */
export function partition(kit: Kit, length: number, tall: boolean, seed: number): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  const panelH = tall ? 1.55 : 1.0;
  block(g, [length, panelH, 0.06], [length / 2, 0.06 + panelH / 2, 0], 0xe9e0cb);
  if (!tall) {
    block(g, [length, 0.04, 0.07], [length / 2, 1.08, 0], 0x9fb6dc);
    block(g, [length - 0.06, 0.26, 0.025], [length / 2, 1.23, 0], 0x9cc3ee, "glass");
    block(g, [length, 0.035, 0.07], [length / 2, 1.375, 0], 0x7fa0dc);
  } else {
    block(g, [length, 0.04, 0.08], [length / 2, 0.06 + panelH + 0.02, 0], 0xcfc6b0);
  }
  const top = tall ? 0.06 + panelH + 0.04 : 1.39;
  const posts = Math.max(1, Math.round(length / 1.4));
  for (let i = 0; i <= posts; i++) {
    const x = (length * i) / posts;
    block(g, [0.06, top, 0.08], [x, top / 2, 0], 0xcfc6b0);
    block(g, [0.09, 0.04, 0.42], [x, 0.02, 0], 0xbfb7a2);
  }
  // Pinned to it: a few notes, and on a tall one a picture.
  const notes = [0xf5c84a, 0x7fd0a0, 0xf59a4a];
  for (let i = 0; i < Math.floor(length / 1.3); i++) {
    if (chance(seed + i) > 0.45) block(g, [0.16, 0.14, 0.012], [0.5 + i * 1.2 + chance(seed + i + 9) * 0.3, tall ? 1.15 : 0.75, 0.036], notes[i % 3] ?? 0xf5c84a);
  }
  if (tall && length > 2) {
    block(g, [0.44, 0.36, 0.02], [length * 0.62, 1.2, 0.04], 0xb9824a);
    block(g, [0.36, 0.28, 0.022], [length * 0.62, 1.2, 0.045], 0xe86a4a);
  }
  return g;
}

/** An open blue bookshelf, its shelves holding books and boxes; it faces +z. */
export function bookshelf(kit: Kit, seed: number): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  for (const [x, z] of [[-0.4, -0.15], [0.4, -0.15], [-0.4, 0.15], [0.4, 0.15]] as const) block(g, [0.04, 1.9, 0.04], [x, 0.95, z], SHELF_BLUE);
  block(g, [0.8, 1.86, 0.015], [0, 0.95, -0.165], 0xcfe0fa, "glass");
  [0.08, 0.5, 0.92, 1.34, 1.76].forEach((y, shelf) => {
    block(g, [0.84, 0.035, 0.36], [0, y, 0], 0xa9c4f3);
    if (shelf === 4) return;
    let x = -0.34;
    for (let n = 0; n < 7 && x < 0.3; n++) {
      const r = chance(seed + shelf * 11 + n);
      if (r > 0.82) {
        // A box lying on the shelf.
        block(g, [0.24, 0.14, 0.26], [x + 0.12, y + 0.09, 0], [0xd9a45a, 0xf2f2f2][n % 2] ?? 0xd9a45a);
        x += 0.28;
      } else if (r > 0.12) {
        const h = 0.24 + chance(seed + n * 3 + shelf) * 0.1;
        block(g, [0.07, h, 0.24], [x + 0.035, y + 0.018 + h / 2, 0], BOOKS[Math.floor(chance(seed + n * 7 + shelf * 5) * BOOKS.length)] ?? 0xf2f2f2);
        x += 0.085;
      } else x += 0.12;
    }
  });
  return g;
}

/** A round little tree in a terracotta pot. */
export function tree(kit: Kit, seed: number): T.Group {
  const { THREE, tube, ball } = kit;
  const g = new THREE.Group();
  tube(g, [0.22, 0.16], 0.3, [0, 0.15, 0], 0xc8643c);
  tube(g, [0.2, 0.2], 0.03, [0, 0.3, 0], 0x5a3a22);
  const trunk = 0.55 + chance(seed) * 0.25;
  tube(g, [0.035, 0.05], trunk, [0, 0.3 + trunk / 2, 0], 0x7a4a2a, 6);
  const crown = ball(g, 0.42, [0, 0.3 + trunk + 0.36, 0], 0x2f9c3c);
  crown.scale.set(1, 1.2, 1);
  ball(g, 0.2, [0.16, 0.3 + trunk + 0.6, 0.16], 0x45b452);
  return g;
}

/** Where a sofa's two sitters are, from its middle; they face +z. */
export const SOFA_SEATS: [number, number][] = [[-0.45, 0.1], [0.45, 0.1]];
export const SOFA_SEAT_Y = 0.4;

/** A blue two-seat sofa with an orange cushion; its front is +z. */
export function sofa(kit: Kit): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [1.9, 0.4, 0.9], [0, 0.2, 0], 0x2d5fd0);
  block(g, [1.9, 0.5, 0.26], [0, 0.63, -0.32], 0x2957c2);
  block(g, [0.24, 0.6, 0.9], [-1.05, 0.3, 0], 0x2450b4);
  block(g, [0.24, 0.6, 0.9], [1.05, 0.3, 0], 0x2450b4);
  block(g, [0.86, 0.06, 0.6], [-0.46, 0.43, 0.12], 0x3a6ce0);
  block(g, [0.86, 0.06, 0.6], [0.46, 0.43, 0.12], 0x3a6ce0);
  return g;
}

/** A green rug with paler stripes. */
export function rug(kit: Kit, w: number, d: number): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [w, 0.02, d], [0, 0.012, 0], 0x2fae4f).castShadow = false;
  for (let i = 1; i < 4; i++) block(g, [w - 0.3, 0.022, 0.1], [0, 0.013, -d / 2 + (d * i) / 4], 0x63cc7c).castShadow = false;
  return g;
}

/** A low teal coffee table with a bowl of fruit. */
export function coffeeTable(kit: Kit): T.Group {
  const { THREE, block, tube, ball } = kit;
  const g = new THREE.Group();
  block(g, [1.0, 0.06, 0.6], [0, 0.4, 0], 0x1f7a6e);
  for (const [x, z] of [[-0.44, -0.24], [0.44, -0.24], [-0.44, 0.24], [0.44, 0.24]] as const) block(g, [0.06, 0.38, 0.06], [x, 0.19, z], 0x175e55);
  tube(g, [0.14, 0.09], 0.07, [0.1, 0.465, 0], 0xe2a04a);
  ball(g, 0.05, [0.07, 0.52, 0.02], 0xd84a4a);
  ball(g, 0.05, [0.15, 0.52, -0.03], 0x5fb85f);
  return g;
}

/** A copier: a pale box with its lid, panel and paper tray. */
export function copier(kit: Kit): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [0.85, 0.85, 0.7], [0, 0.425, 0], 0xe6e6e1);
  block(g, [0.9, 0.12, 0.74], [0, 0.91, 0], 0xd2d3cf);
  block(g, [0.5, 0.03, 0.5], [-0.1, 0.985, 0], 0xf4f4f1);
  block(g, [0.22, 0.03, 0.2], [0.3, 0.985, 0.2], 0x8fa3c8);
  block(g, [0.36, 0.03, 0.5], [0.6, 0.6, 0], 0xf4f4f1);
  for (const y of [0.2, 0.42]) block(g, [0.7, 0.012, 0.012], [0, y, 0.352], 0xb4b5b0);
  return g;
}

/** A waste bin. */
export function bin(kit: Kit): T.Group {
  const g = new kit.THREE.Group();
  kit.tube(g, [0.17, 0.14], 0.4, [0, 0.2, 0], 0xaab0b8);
  kit.tube(g, [0.18, 0.18], 0.03, [0, 0.4, 0], 0x8d949d);
  return g;
}

/** A low blue cabinet with dark glass doors and something on top; its doors face +z. */
export function cabinet(kit: Kit, seed: number): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [1.1, 0.8, 0.46], [0, 0.4, 0], 0x6c8fe0);
  block(g, [1.14, 0.04, 0.5], [0, 0.82, 0], 0x9db6ee);
  block(g, [0.48, 0.6, 0.012], [-0.26, 0.42, 0.232], 0x2b3550);
  block(g, [0.48, 0.6, 0.012], [0.26, 0.42, 0.232], 0x2b3550);
  if (chance(seed) > 0.5) {
    block(g, [0.3, 0.14, 0.34], [-0.2, 0.91, 0], 0xffffff);
  } else {
    block(g, [0.5, 0.12, 0.22], [0.1, 0.9, 0], 0x8a5a3a);
    for (const x of [-0.06, 0.1, 0.26]) kit.ball(g, 0.07, [x, 1.0, 0], 0x4fae5a);
  }
  return g;
}

export type Pose = "desk" | "sofa" | "stand";
export type Person = { group: T.Group; arms: T.Object3D[]; body: T.Object3D; pose: Pose };

/**
 * A person dressed in an avatar's colours, looking -z: sitting at a desk with their hands on the keyboard, sitting on
 * a sofa with a laptop, or standing. `seatY` is the top of what they sit on.
 */
export function person(kit: Kit, c: CrewColours, pose: Pose, seatY = 0.49): Person {
  const { THREE, block } = kit;
  const group = new THREE.Group();
  const seated = pose !== "stand";
  const hip = seated ? seatY + 0.07 : 0.86;
  for (const side of [-1, 1]) {
    if (seated) {
      block(group, [0.13, 0.13, 0.46], [side * 0.085, hip, -0.2], c.trousers);
      block(group, [0.12, hip, 0.12], [side * 0.085, hip / 2, -0.39], c.trousers);
      block(group, [0.13, 0.07, 0.22], [side * 0.085, 0.035, -0.43], c.shoe);
    } else {
      block(group, [0.13, hip - 0.06, 0.14], [side * 0.085, (hip - 0.06) / 2 + 0.06, 0], c.trousers);
      block(group, [0.13, 0.07, 0.23], [side * 0.085, 0.035, -0.04], c.shoe);
    }
  }
  const body = new THREE.Group();
  body.position.y = hip;
  group.add(body);
  block(body, [0.36, 0.52, 0.2], [0, 0.27, 0], c.uniform);
  block(body, [0.18, 0.05, 0.205], [0, 0.51, 0], c.collar);
  block(body, [0.1, 0.06, 0.1], [0, 0.55, 0], c.skin);
  block(body, [0.26, 0.27, 0.26], [0, 0.71, 0], c.skin);
  block(body, [0.28, 0.09, 0.28], [0, 0.87, 0], c.hair);
  block(body, [0.28, 0.24, 0.06], [0, 0.76, 0.12], c.hair);
  block(body, [0.04, 0.045, 0.01], [-0.06, 0.72, -0.132], c.eye);
  block(body, [0.04, 0.045, 0.01], [0.06, 0.72, -0.132], c.eye);
  const arms: T.Object3D[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.23, 0.48, 0);
    shoulder.rotation.x = pose === "desk" ? 1.15 : pose === "sofa" ? 0.85 : 0.04;
    block(shoulder, [0.1, 0.4, 0.11], [0, -0.19, 0], c.sleeve);
    block(shoulder, [0.09, 0.08, 0.09], [0, -0.42, 0], c.skin);
    body.add(shoulder);
    arms.push(shoulder);
  }
  if (pose === "sofa") {
    // A laptop open on their lap.
    block(group, [0.32, 0.02, 0.22], [0, hip + 0.08, -0.3], 0xb8bdc6);
    const lid = block(group, [0.32, 0.2, 0.015], [0, hip + 0.17, -0.42], 0xb8bdc6);
    lid.rotation.x = -0.25;
  }
  return { group, arms, body, pose };
}
