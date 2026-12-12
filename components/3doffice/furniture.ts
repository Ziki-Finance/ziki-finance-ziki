import type * as T from "three";
import { CREW_SIZE, type CrewColours, type CrewPose } from "@/components/agent-robots/crew-rig";

/**
 * The 3D office's furniture and people (#1723), each built from a few boxes and cylinders, with small drawn pictures
 * for what is too fine to build (a screen's contents, a keyboard's keys). Everything is made facing the back right
 * wall (-z): a desk's sitter is on its +z side, looking -z.
 */

type Vec = [number, number, number];
type Finish = "lit" | "glow" | "glass";
/** The pictures: what a screen shows, and a keyboard's keys. */
type Picture = "screenWindow" | "screenDoc" | "screenCode" | "screenChart" | "keys" | "globe";

/** Shared shapes and paints, so a whole office is a few geometries and materials. */
export type Kit = {
  THREE: typeof T;
  block: (parent: T.Object3D, size: Vec, at: Vec, color: number, finish?: Finish) => T.Mesh;
  tube: (parent: T.Object3D, radius: [number, number], height: number, at: Vec, color: number, sides?: number) => T.Mesh;
  ball: (parent: T.Object3D, radius: number, at: Vec, color: number) => T.Mesh;
  /** A picture on a flat card, facing +z, or lying face up when `flat`. */
  plate: (parent: T.Object3D, size: [number, number], at: Vec, picture: Picture, flat?: boolean) => T.Mesh;
  dispose: () => void;
};

function draw(picture: Picture, ctx: CanvasRenderingContext2D, s: number): void {
  const lines = (x: number, y: number, widths: number[], color: string, h = 5, gap = 10) => {
    ctx.fillStyle = color;
    widths.forEach((w, i) => ctx.fillRect(x, y + i * gap, w, h));
  };
  if (picture === "screenWindow") {
    ctx.fillStyle = "#2f6fd6";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#f4f7fc";
    ctx.fillRect(14, 16, 78, 70);
    ctx.fillStyle = "#1d4fa8";
    ctx.fillRect(14, 16, 78, 10);
    lines(20, 34, [60, 48, 64, 40], "#9db4d6");
    ctx.fillStyle = "#f4f7fc";
    ctx.fillRect(60, 60, 56, 50);
    ctx.fillStyle = "#3fa56a";
    ctx.fillRect(60, 60, 56, 9);
    lines(66, 76, [42, 30, 38], "#b9c7dc");
  } else if (picture === "screenDoc") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#3f7fe0";
    ctx.fillRect(0, 0, s, 16);
    lines(12, 28, [96, 84, 100, 60, 92, 78, 98, 40], "#b4bccb", 5, 11);
    ctx.fillStyle = "#3fa56a";
    ctx.fillRect(12, 28, 30, 5);
  } else if (picture === "screenCode") {
    ctx.fillStyle = "#1f2a3d";
    ctx.fillRect(0, 0, s, s);
    const tints = ["#7fd0a0", "#8fb8ff", "#f5c86a", "#e58fb0"];
    [60, 84, 44, 70, 92, 36, 66, 50, 80].forEach((w, i) => {
      ctx.fillStyle = tints[i % tints.length] ?? "#8fb8ff";
      ctx.fillRect(10 + (i % 3) * 8, 12 + i * 12, w, 5);
    });
  } else if (picture === "screenChart") {
    ctx.fillStyle = "#f4f7fc";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#3f7fe0";
    ctx.fillRect(0, 0, s, 14);
    [40, 62, 30, 78, 54].forEach((h, i) => {
      ctx.fillStyle = i % 2 ? "#3fa56a" : "#3f7fe0";
      ctx.fillRect(16 + i * 21, 112 - h, 14, h);
    });
    ctx.fillStyle = "#9aa6b8";
    ctx.fillRect(10, 112, 108, 3);
  } else if (picture === "keys") {
    ctx.fillStyle = "#f3f2ec";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#c9c8c0";
    for (let row = 0; row < 4; row++) for (let col = 0; col < 12; col++) ctx.fillRect(6 + col * 9.8 + (row % 2) * 2, 14 + row * 24, 7.4, 17);
    ctx.fillRect(34, 110, 60, 12);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#3f8fe0";
    ctx.beginPath();
    ctx.arc(64, 52, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#4fae5a";
    ctx.beginPath();
    ctx.ellipse(54, 44, 14, 10, 0.5, 0, Math.PI * 2);
    ctx.ellipse(76, 62, 10, 13, -0.4, 0, Math.PI * 2);
    ctx.fill();
    lines(22, 98, [84, 64], "#9aa6b8", 5, 11);
  }
}

export function makeKit(THREE: typeof T): Kit {
  const geometries = new Map<string, T.BufferGeometry>();
  const materials = new Map<string, T.Material>();
  const textures: T.Texture[] = [];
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
  const pictured = (picture: Picture) => {
    let found = materials.get(picture);
    if (!found) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext("2d");
      if (ctx) draw(picture, ctx, 128);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      textures.push(texture);
      materials.set(picture, (found = new THREE.MeshBasicMaterial({ map: texture })));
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
    plate: (parent, size, at, picture, flat = false) => {
      const mesh = new THREE.Mesh(shape(`p${size.join(":")}`, () => new THREE.PlaneGeometry(...size)), pictured(picture));
      mesh.position.set(...at);
      if (flat) mesh.rotation.x = -Math.PI / 2;
      parent.add(mesh);
      return mesh;
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

/** A number from 0 to 1 that is always the same for the same seed: what makes each desk and person a little different. */
export function chance(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 4.1414) * 43758.5453;
  return x - Math.floor(x);
}
const pick = <V>(list: readonly V[], seed: number): V => list[Math.floor(chance(seed) * list.length) % list.length] as V;

const CREAM = 0xf0eadb;
const CREAM_SIDE = 0xddd5c2;
const CREAM_FRONT = 0xe8e1cf;
const CREAM_LINE = 0xb9b09b;
const CHAIR_BLUE = 0x2f5fc4;
const CHAIR_GREY = 0x6d7480;
const METAL = 0x8a909a;
const SHELF_BLUE = 0x7ea3ea;
const BOOKS = [0x8f6fd8, 0xe9963a, 0xd84a4a, 0x4aa3d8, 0x5fb85f, 0xf2f2f2, 0xe7c04a];
const SCREENS: Picture[] = ["screenWindow", "screenDoc", "screenCode", "screenChart"];

/** Where a desk's sitter is, from the desk's middle. */
export const DESK_SEAT_Z = 0.66;

/**
 * A cream desk: a top on a drawer unit at one side and a panel at the other, with a monitor showing something, a
 * keyboard, a mouse on its mat, and a few things that differ from desk to desk. `on` lights its screen.
 */
export function desk(kit: Kit, { drawers, seed, on }: { drawers: 1 | -1; seed: number; on: boolean }): T.Group {
  const { THREE, block, tube, plate } = kit;
  const g = new THREE.Group();
  block(g, [1.5, 0.05, 0.75], [0, 0.74, 0], CREAM);
  block(g, [1.5, 0.02, 0.75], [0, 0.705, 0], CREAM_LINE);
  block(g, [0.05, 0.7, 0.7], [-drawers * 0.72, 0.35, 0], CREAM_SIDE);
  block(g, [1.0, 0.42, 0.03], [-drawers * 0.22, 0.48, -0.33], CREAM_SIDE);
  // The drawer unit: three drawer fronts, each with its handle, facing the sitter.
  block(g, [0.46, 0.69, 0.68], [drawers * 0.5, 0.35, 0], CREAM_SIDE);
  for (const y of [0.14, 0.36, 0.58]) {
    block(g, [0.41, 0.19, 0.014], [drawers * 0.5, y, 0.342], CREAM_FRONT);
    block(g, [0.14, 0.025, 0.02], [drawers * 0.5, y + 0.03, 0.356], METAL);
  }
  // The monitor, off to the side away from the drawers: a boxy one or a flat one, showing its agent's work.
  const mx = -drawers * (0.12 + chance(seed) * 0.15);
  const showing = pick(SCREENS, seed + 5);
  if (chance(seed + 1) > 0.45) {
    block(g, [0.28, 0.04, 0.28], [mx, 0.785, -0.14], 0xc9ccd1);
    block(g, [0.16, 0.05, 0.16], [mx, 0.82, -0.14], 0xc9ccd1);
    block(g, [0.46, 0.4, 0.3], [mx, 1.03, -0.1], 0xdcdee2);
    block(g, [0.34, 0.3, 0.16], [mx, 1.03, -0.3], 0xcfd2d7);
    block(g, [0.4, 0.33, 0.012], [mx, 1.04, 0.052], 0x2b313c, "glow");
    if (on) plate(g, [0.37, 0.3], [mx, 1.04, 0.06], showing);
    block(g, [0.03, 0.015, 0.012], [mx + 0.18, 0.86, 0.052], 0x4fae5a, "glow");
    // A note stuck to its corner.
    if (chance(seed + 8) > 0.5) block(g, [0.07, 0.07, 0.01], [mx - 0.2, 1.17, 0.056], 0xf5c84a);
  } else {
    block(g, [0.24, 0.025, 0.18], [mx, 0.777, -0.18], 0x9aa1ab);
    block(g, [0.05, 0.16, 0.04], [mx, 0.86, -0.2], 0x9aa1ab);
    block(g, [0.58, 0.38, 0.035], [mx, 1.1, -0.18], 0xc9ccd1);
    block(g, [0.53, 0.33, 0.01], [mx, 1.1, -0.16], 0x2b313c, "glow");
    if (on) plate(g, [0.5, 0.3], [mx, 1.1, -0.154], showing);
  }
  // The keyboard, with its keys, and the mouse on its mat.
  block(g, [0.44, 0.022, 0.16], [mx, 0.776, 0.2], 0xf3f2ec);
  plate(g, [0.42, 0.14], [mx, 0.788, 0.2], "keys", true);
  block(g, [0.2, 0.008, 0.17], [mx + 0.36 * drawers, 0.769, 0.21], chance(seed + 9) > 0.5 ? 0x3f6fd8 : 0x3fa56a);
  block(g, [0.05, 0.025, 0.08], [mx + 0.36 * drawers, 0.785, 0.21], 0xffffff);
  // On the drawer side: a paper tray, a mug, a telephone.
  if (chance(seed + 2) > 0.3) {
    block(g, [0.3, 0.05, 0.24], [drawers * 0.52, 0.79, -0.2], 0x6d8fd6);
    block(g, [0.26, 0.02, 0.2], [drawers * 0.52, 0.825, -0.2], 0xffffff);
    block(g, [0.3, 0.012, 0.24], [drawers * 0.52, 0.87, -0.2], 0x6d8fd6);
    block(g, [0.012, 0.08, 0.24], [drawers * 0.52 + 0.145, 0.83, -0.2], 0x6d8fd6);
  }
  if (chance(seed + 3) > 0.35) {
    const mugX = drawers * 0.62;
    tube(g, [0.04, 0.035], 0.09, [mugX, 0.81, 0.24], pick([0xd84a4a, 0x4fae5a, 0xffffff], seed + 4));
    block(g, [0.015, 0.05, 0.04], [mugX + 0.045, 0.81, 0.24], 0xe8e8e8);
  }
  if (chance(seed + 10) > 0.4) {
    block(g, [0.17, 0.04, 0.2], [drawers * 0.3, 0.785, -0.22], 0x51627f);
    block(g, [0.05, 0.035, 0.2], [drawers * 0.3 - 0.06, 0.82, -0.22], 0x3d4b63);
    block(g, [0.08, 0.01, 0.1], [drawers * 0.3 + 0.03, 0.808, -0.2], 0xc9d3e6);
  }
  // On the other side: sometimes a box, a plant in flower, or a stack of paper.
  const extra = chance(seed + 6);
  if (extra > 0.75) {
    block(g, [0.26, 0.2, 0.22], [-drawers * 0.56, 0.865, -0.2], 0xd9a45a);
    block(g, [0.28, 0.02, 0.1], [-drawers * 0.56, 0.97, -0.27], 0xc8924a);
  } else if (extra > 0.5) {
    tube(g, [0.05, 0.04], 0.07, [-drawers * 0.58, 0.8, -0.24], 0xc8643c);
    kit.ball(g, 0.07, [-drawers * 0.58, 0.9, -0.24], 0x3aa648);
    kit.ball(g, 0.03, [-drawers * 0.58, 0.98, -0.24], 0xf5c84a);
  } else if (extra > 0.3) {
    block(g, [0.24, 0.1, 0.3], [-drawers * 0.56, 0.815, -0.12], 0xffffff);
    block(g, [0.24, 0.012, 0.3], [-drawers * 0.56, 0.87, -0.12], 0xe9963a);
  }
  return g;
}

/** An office chair: a padded seat and back, armrests, a pole, and a five-armed base on casters. Its sitter looks -z. */
export function chair(kit: Kit, blue: boolean): T.Group {
  const { THREE, block, tube } = kit;
  const g = new THREE.Group();
  const cloth = blue ? CHAIR_BLUE : CHAIR_GREY;
  const clothLit = blue ? 0x3d70dc : 0x7e8591;
  block(g, [0.46, 0.08, 0.44], [0, 0.45, 0], CHAIR_BLUE);
  block(g, [0.4, 0.02, 0.38], [0, 0.495, 0], 0x3d70dc);
  block(g, [0.44, 0.52, 0.06], [0, 0.87, 0.24], cloth);
  block(g, [0.36, 0.42, 0.02], [0, 0.88, 0.205], clothLit);
  block(g, [0.06, 0.24, 0.04], [0, 0.56, 0.25], 0x4b5260);
  for (const side of [-1, 1]) {
    block(g, [0.03, 0.2, 0.03], [side * 0.25, 0.58, 0.06], 0x4b5260);
    block(g, [0.05, 0.03, 0.26], [side * 0.25, 0.69, 0.02], 0x2f343c);
  }
  tube(g, [0.03, 0.03], 0.3, [0, 0.27, 0], METAL);
  tube(g, [0.05, 0.05], 0.06, [0, 0.12, 0], 0x5d636d);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const arm = block(g, [0.045, 0.03, 0.3], [Math.sin(a) * 0.15, 0.085, Math.cos(a) * 0.15], METAL);
    arm.rotation.y = a;
    block(g, [0.05, 0.06, 0.05], [Math.sin(a) * 0.3, 0.03, Math.cos(a) * 0.3], 0x2f343c);
  }
  return g;
}

/**
 * A partition `length` long, running along x from its start: a beige panel on feet with a strip of blue glass along
 * its top. A tall one walls off a lounge: no glass, and things pinned to it.
 */
export function partition(kit: Kit, length: number, tall: boolean, seed: number): T.Group {
  const { THREE, block, tube, plate } = kit;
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
  // Pinned to it: a few notes; on a tall one a picture, a clock and a poster.
  const notes = [0xf5c84a, 0x7fd0a0, 0xf59a4a];
  for (let i = 0; i < Math.floor(length / 1.3); i++) {
    if (chance(seed + i) > 0.45) {
      const x = 0.5 + i * 1.2 + chance(seed + i + 9) * 0.3;
      block(g, [0.16, 0.14, 0.012], [x, tall ? 1.05 : 0.75, 0.036], notes[i % 3] ?? 0xf5c84a);
      block(g, [0.12, 0.12, 0.012], [x + 0.2, tall ? 0.9 : 0.62, 0.036], notes[(i + 1) % 3] ?? 0xf5c84a);
    }
  }
  if (tall && length > 2) {
    block(g, [0.44, 0.36, 0.02], [length * 0.2, 1.2, 0.04], 0xb9824a);
    block(g, [0.36, 0.28, 0.022], [length * 0.2, 1.2, 0.045], 0xe86a4a);
    block(g, [0.36, 0.1, 0.024], [length * 0.2, 1.11, 0.046], 0x8a4fc0);
    const clock = tube(g, [0.15, 0.15], 0.03, [length * 0.5, 1.3, 0.045], 0x3fa56a, 16);
    clock.rotation.x = Math.PI / 2;
    const face = tube(g, [0.12, 0.12], 0.032, [length * 0.5, 1.3, 0.047], 0xffffff, 16);
    face.rotation.x = Math.PI / 2;
    block(g, [0.012, 0.09, 0.01], [length * 0.5, 1.34, 0.066], 0x2b313c);
    block(g, [0.07, 0.012, 0.01], [length * 0.5 + 0.03, 1.3, 0.066], 0x2b313c);
    block(g, [0.4, 0.52, 0.015], [length * 0.78, 1.15, 0.038], 0xffffff);
    plate(g, [0.36, 0.48], [length * 0.78, 1.15, 0.048], "globe");
  }
  return g;
}

/** An open blue bookshelf, its shelves holding books, binders and boxes; it faces +z. */
export function bookshelf(kit: Kit, seed: number): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  for (const [x, z] of [[-0.4, -0.15], [0.4, -0.15], [-0.4, 0.15], [0.4, 0.15]] as const) block(g, [0.04, 1.9, 0.04], [x, 0.95, z], SHELF_BLUE);
  block(g, [0.8, 1.86, 0.015], [0, 0.95, -0.165], 0xcfe0fa, "glass");
  [0.08, 0.5, 0.92, 1.34, 1.76].forEach((y, shelf) => {
    block(g, [0.84, 0.035, 0.36], [0, y, 0], 0xa9c4f3);
    if (shelf === 4) {
      // On top: a plant in its pot.
      if (chance(seed + 90) > 0.4) {
        kit.tube(g, [0.07, 0.05], 0.1, [0.15, y + 0.07, 0], 0xc8643c);
        kit.ball(g, 0.1, [0.15, y + 0.2, 0], 0x3aa648);
      }
      return;
    }
    let x = -0.34;
    for (let n = 0; n < 7 && x < 0.3; n++) {
      const r = chance(seed + shelf * 11 + n);
      if (r > 0.82) {
        // A box lying on the shelf.
        block(g, [0.24, 0.14, 0.26], [x + 0.12, y + 0.09, 0], [0xd9a45a, 0xf2f2f2][n % 2] ?? 0xd9a45a);
        x += 0.28;
      } else if (r > 0.12) {
        const h = 0.24 + chance(seed + n * 3 + shelf) * 0.1;
        const color = pick(BOOKS, seed + n * 7 + shelf * 5);
        block(g, [0.07, h, 0.24], [x + 0.035, y + 0.018 + h / 2, 0], color);
        // Its label, on the spine.
        block(g, [0.045, 0.05, 0.01], [x + 0.035, y + 0.018 + h * 0.7, 0.121], 0xffffff);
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
  tube(g, [0.235, 0.235], 0.05, [0, 0.3, 0], 0xd87a50);
  tube(g, [0.2, 0.2], 0.03, [0, 0.32, 0], 0x5a3a22);
  const trunk = 0.55 + chance(seed) * 0.25;
  tube(g, [0.035, 0.05], trunk, [0, 0.3 + trunk / 2, 0], 0x7a4a2a, 6);
  const y = 0.3 + trunk;
  ball(g, 0.42, [0, y + 0.36, 0], 0x2f9c3c).scale.set(1, 1.2, 1);
  ball(g, 0.2, [0.18, y + 0.62, 0.16], 0x45b452);
  ball(g, 0.2, [-0.2, y + 0.3, 0.2], 0x38a546);
  ball(g, 0.2, [0.22, y + 0.2, -0.12], 0x278a33);
  return g;
}

/** Where a sofa's two sitters are, from its middle; they face +z. */
export const SOFA_SEATS: [number, number][] = [[-0.45, 0.1], [0.45, 0.1]];
export const SOFA_SEAT_Y = 0.4;

/** A blue two-seat sofa: seat and back cushions between two rounded arms; its front is +z. */
export function sofa(kit: Kit): T.Group {
  const { THREE, block, tube } = kit;
  const g = new THREE.Group();
  block(g, [1.9, 0.34, 0.9], [0, 0.17, 0], 0x2957c2);
  block(g, [1.9, 0.52, 0.2], [0, 0.6, -0.35], 0x2957c2);
  for (const side of [-1, 1]) {
    block(g, [0.24, 0.5, 0.9], [side * 1.05, 0.25, 0], 0x2450b4);
    const roll = tube(g, [0.14, 0.14], 0.9, [side * 1.05, 0.52, 0], 0x2d5fd0, 10);
    roll.rotation.x = Math.PI / 2;
    block(g, [0.88, 0.1, 0.62], [side * 0.46, 0.39, 0.12], 0x3a6ce0);
    block(g, [0.86, 0.4, 0.14], [side * 0.46, 0.66, -0.2], 0x3466d8);
  }
  block(g, [1.9, 0.03, 0.03], [0, 0.02, 0.44], 0x1d3f96);
  return g;
}

/** A green rug with paler stripes and a border. */
export function rug(kit: Kit, w: number, d: number): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [w, 0.02, d], [0, 0.012, 0], 0x1f8f3f).castShadow = false;
  block(g, [w - 0.16, 0.021, d - 0.16], [0, 0.0125, 0], 0x2fae4f).castShadow = false;
  for (let i = 1; i < 5; i++) block(g, [w - 0.4, 0.022, 0.08], [0, 0.013, -d / 2 + (d * i) / 5], 0x63cc7c).castShadow = false;
  return g;
}

/** A low teal coffee table with a bowl of fruit and a magazine. */
export function coffeeTable(kit: Kit): T.Group {
  const { THREE, block, tube, ball } = kit;
  const g = new THREE.Group();
  block(g, [1.0, 0.06, 0.6], [0, 0.4, 0], 0x1f7a6e);
  block(g, [0.9, 0.03, 0.5], [0, 0.16, 0], 0x1a6a5f);
  for (const [x, z] of [[-0.44, -0.24], [0.44, -0.24], [-0.44, 0.24], [0.44, 0.24]] as const) block(g, [0.06, 0.38, 0.06], [x, 0.19, z], 0x175e55);
  tube(g, [0.14, 0.09], 0.07, [0.14, 0.465, 0], 0xe2a04a);
  ball(g, 0.05, [0.11, 0.52, 0.02], 0xd84a4a);
  ball(g, 0.05, [0.19, 0.52, -0.03], 0x5fb85f);
  ball(g, 0.045, [0.14, 0.53, -0.06], 0xf5c84a);
  block(g, [0.24, 0.012, 0.3], [-0.24, 0.436, 0.02], 0xffffff).rotation.y = 0.3;
  return g;
}

/** A copier: a pale cabinet with paper drawers, a lid, a control panel and an output tray. */
export function copier(kit: Kit): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [0.85, 0.85, 0.7], [0, 0.425, 0], 0xe6e6e1);
  block(g, [0.9, 0.12, 0.74], [0, 0.91, 0], 0xd2d3cf);
  block(g, [0.52, 0.04, 0.52], [-0.12, 0.99, -0.04], 0xf4f4f1);
  block(g, [0.26, 0.03, 0.2], [0.28, 0.985, 0.22], 0x51627f);
  block(g, [0.05, 0.012, 0.05], [0.22, 1.005, 0.22], 0x4fae5a, "glow");
  block(g, [0.05, 0.012, 0.05], [0.3, 1.005, 0.22], 0xd84a4a, "glow");
  block(g, [0.1, 0.012, 0.06], [0.33, 1.005, 0.15], 0xa5e0f3, "glow");
  block(g, [0.4, 0.03, 0.5], [0.62, 0.62, 0], 0xf4f4f1);
  block(g, [0.3, 0.02, 0.4], [0.62, 0.645, 0], 0xffffff);
  for (const y of [0.14, 0.34, 0.54]) {
    block(g, [0.74, 0.17, 0.012], [0, y, 0.352], 0xf0f0ec);
    block(g, [0.2, 0.025, 0.02], [0, y + 0.04, 0.362], 0xb4b5b0);
  }
  return g;
}

/** A ribbed steel waste bin. */
export function bin(kit: Kit): T.Group {
  const g = new kit.THREE.Group();
  kit.tube(g, [0.17, 0.14], 0.4, [0, 0.2, 0], 0xb4bac2);
  for (const y of [0.1, 0.2, 0.3]) kit.tube(g, [0.15 + y * 0.085, 0.15 + y * 0.085], 0.015, [0, y, 0], 0x8d949d);
  kit.tube(g, [0.18, 0.18], 0.03, [0, 0.4, 0], 0x8d949d);
  return g;
}

/** A low blue cabinet with dark glass doors and something on top; its doors face +z. */
export function cabinet(kit: Kit, seed: number): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [1.1, 0.8, 0.46], [0, 0.4, 0], 0x6c8fe0);
  block(g, [1.14, 0.04, 0.5], [0, 0.82, 0], 0x9db6ee);
  for (const side of [-1, 1]) {
    block(g, [0.48, 0.6, 0.012], [side * 0.26, 0.42, 0.232], 0x2b3550);
    block(g, [0.1, 0.5, 0.013], [side * 0.26 - 0.08, 0.42, 0.234], 0x3d4a6c);
    block(g, [0.02, 0.1, 0.02], [side * 0.05, 0.42, 0.244], 0xd9e2f7);
  }
  if (chance(seed) > 0.5) {
    block(g, [0.3, 0.14, 0.34], [-0.2, 0.91, 0], 0xffffff);
    block(g, [0.3, 0.012, 0.34], [-0.2, 0.986, 0], 0xd9dde4);
  } else {
    block(g, [0.5, 0.12, 0.22], [0.1, 0.9, 0], 0x8a5a3a);
    for (const x of [-0.06, 0.1, 0.26]) {
      kit.ball(g, 0.07, [x, 1.0, 0], 0x4fae5a);
      kit.ball(g, 0.03, [x + 0.02, 1.07, 0.02], x > 0 ? 0xf5c84a : 0xe86a8a);
    }
  }
  return g;
}

/** A window 1.7 wide in a wall, facing +z: a white frame and cross-bars over cyan glass with a glint, on a sill. */
export function windowPane(kit: Kit): T.Group {
  const { THREE, block } = kit;
  const g = new THREE.Group();
  block(g, [1.7, 1.25, 0.05], [0, 1.62, 0.025], 0xffffff);
  block(g, [1.58, 1.13, 0.02], [0, 1.62, 0.046], 0x9ddcf2, "glow");
  // The light catching the glass.
  for (const [x, w] of [[-0.5, 0.16], [-0.24, 0.06], [0.42, 0.12]] as const) {
    const glint = block(g, [w, 1.5, 0.004], [x, 1.62, 0.058], 0xd7f3fb, "glow");
    glint.rotation.z = -0.6;
  }
  // The frame over it again, hiding the glints' ends, and the bars.
  block(g, [1.7, 0.07, 0.03], [0, 2.21, 0.06], 0xffffff);
  block(g, [1.7, 0.07, 0.03], [0, 1.03, 0.06], 0xffffff);
  block(g, [0.07, 1.25, 0.03], [-0.82, 1.62, 0.06], 0xffffff);
  block(g, [0.07, 1.25, 0.03], [0.82, 1.62, 0.06], 0xffffff);
  block(g, [0.05, 1.13, 0.03], [0, 1.62, 0.06], 0xffffff);
  block(g, [1.6, 0.035, 0.03], [0, 1.78, 0.06], 0xffffff);
  block(g, [1.84, 0.06, 0.2], [0, 0.97, 0.1], 0xffffff);
  block(g, [1.84, 0.03, 0.03], [0, 0.93, 0.18], 0xd9dde8);
  return g;
}

export type Pose = "desk" | "sofa" | "stand";
/** A person and their joints. The front arm and leg are their left ones, as in a pose (crew-rig.ts); one sitting has no leg joints. */
export type Person = {
  group: T.Group;
  pose: Pose;
  figure: T.Object3D;
  body: T.Object3D;
  head: T.Object3D;
  shoulders: [T.Object3D, T.Object3D];
  elbows: [T.Object3D, T.Object3D];
  hips: [T.Object3D, T.Object3D] | null;
  knees: [T.Object3D, T.Object3D] | null;
};

/** How tall a standing person's hips are, and so how big one of a pose's drawing units is here. */
const HIP = 0.86;
const UNIT = HIP / (CREW_SIZE.height - CREW_SIZE.hipY);

/**
 * Puts a person in a pose from the shared animations (crew-animations.ts). A pose's angles are a side view's: a limb
 * hangs at 0 and swings forward when negative, which here is a turn the other way about the axis across the body.
 * One sitting keeps their seat: only the body, head and arms move.
 */
export function setPose(p: Person, pose: CrewPose): void {
  if (p.hips && p.knees) {
    p.figure.position.y = pose.bob * UNIT;
    p.figure.rotation.y = pose.turn ?? 0;
    [[pose.frontHip, pose.frontKnee, pose.frontLegOut], [pose.backHip, pose.backKnee, pose.backLegOut]].forEach(([hip, knee, out], i) => {
      p.hips![i]!.rotation.set(-(hip ?? 0), 0, (i ? 1 : -1) * (out ?? 0));
      p.knees![i]!.rotation.x = -(knee ?? 0);
    });
  }
  p.body.rotation.set(-pose.torso, 0, pose.sway ?? 0);
  p.head.rotation.set(-pose.head, pose.headTurn ?? 0, 0);
  [[pose.frontShoulder, pose.frontElbow, pose.frontArmOut], [pose.backShoulder, pose.backElbow, pose.backArmOut]].forEach(([shoulder, elbow, out], i) => {
    p.shoulders[i]!.rotation.set(-(shoulder ?? 0), 0, (i ? 1 : -1) * (0.04 + (out ?? 0)));
    p.elbows[i]!.rotation.x = -(elbow ?? 0);
  });
}

const TIES = [0xd84a4a, 0x2f5fc4, 0x3fa56a, 0x8f6fd8];

/**
 * A person dressed in an avatar's colours, looking -z: sitting at a desk with their hands on the keyboard, sitting on
 * a sofa with a laptop, or standing, perhaps holding a mug or a folder or wearing headphones. Their face, hair and
 * what they wear over their shirt differ by `seed`. `seatY` is the top of what they sit on.
 */
export function person(kit: Kit, c: CrewColours, pose: Pose, seed: number, seatY = 0.49): Person {
  const { THREE, block, tube } = kit;
  const group = new THREE.Group();
  const seated = pose !== "stand";
  const hip = seated ? seatY + 0.07 : HIP;
  // Everything that lifts and turns with them hangs on the figure.
  const figure = new THREE.Group();
  group.add(figure);
  const hips: T.Object3D[] = [];
  const knees: T.Object3D[] = [];
  for (const side of [-1, 1]) {
    if (seated) {
      block(group, [0.14, 0.13, 0.46], [side * 0.09, hip, -0.2], c.trousers);
      block(group, [0.12, hip - 0.05, 0.12], [side * 0.09, (hip - 0.05) / 2 + 0.05, -0.39], c.trousersBack);
      block(group, [0.13, 0.07, 0.24], [side * 0.09, 0.05, -0.44], c.shoe);
      block(group, [0.135, 0.02, 0.25], [side * 0.09, 0.01, -0.44], c.shoeBack);
    } else {
      // A leg that bends: a thigh from the hip, and a shin with its shoe from the knee.
      const cloth = side < 0 ? c.trousers : c.trousersBack;
      const hipJoint = new THREE.Group();
      hipJoint.position.set(side * 0.09, hip, 0);
      block(hipJoint, [0.14, 0.42, 0.15], [0, -0.19, 0], cloth);
      const knee = new THREE.Group();
      knee.position.y = -0.4;
      block(knee, [0.135, 0.38, 0.145], [0, -0.19, 0], cloth);
      block(knee, [0.14, 0.07, 0.25], [0, -0.41, -0.05], c.shoe);
      block(knee, [0.145, 0.02, 0.26], [0, -0.45, -0.05], c.shoeBack);
      hipJoint.add(knee);
      figure.add(hipJoint);
      hips.push(hipJoint);
      knees.push(knee);
    }
  }
  const body = new THREE.Group();
  body.position.y = hip;
  figure.add(body);

  // What they wear: a shirt with its collar, and over it a jacket and tie, a jumper, or nothing more.
  const outfit = Math.floor(chance(seed + 1) * 3);
  block(body, [0.38, 0.5, 0.21], [0, 0.27, 0], c.uniform);
  block(body, [0.385, 0.045, 0.215], [0, 0.03, 0], 0x2b2f36);
  block(body, [0.05, 0.035, 0.01], [0, 0.03, -0.11], 0xc9a548);
  if (outfit === 0) {
    // A jacket open over a white shirt, with a tie.
    block(body, [0.11, 0.42, 0.012], [0, 0.31, -0.106], 0xffffff);
    block(body, [0.04, 0.34, 0.014], [0, 0.31, -0.108], pick(TIES, seed + 2));
    block(body, [0.07, 0.07, 0.016], [-0.075, 0.47, -0.108], c.uniformShade);
    block(body, [0.07, 0.07, 0.016], [0.075, 0.47, -0.108], c.uniformShade);
  } else if (outfit === 1) {
    // A jumper: a band at its hem, and the shirt's collar showing.
    block(body, [0.385, 0.06, 0.215], [0, 0.085, 0], c.uniformShade);
    block(body, [0.16, 0.04, 0.012], [0, 0.5, -0.106], 0xffffff);
  } else {
    // A shirt: its placket, buttons and a pocket.
    block(body, [0.035, 0.44, 0.012], [0, 0.29, -0.106], c.uniformShade);
    for (const y of [0.16, 0.28, 0.4]) block(body, [0.018, 0.018, 0.014], [0, y, -0.108], 0xffffff);
    block(body, [0.09, 0.08, 0.012], [0.1, 0.36, -0.106], c.uniformShade);
  }
  block(body, [0.1, 0.05, 0.215], [-0.09, 0.515, 0], c.collar);
  block(body, [0.1, 0.05, 0.215], [0.09, 0.515, 0], c.collar);
  block(body, [0.11, 0.07, 0.11], [0, 0.55, 0], c.skinShade);

  // The head: a face with brows, eyes, a nose and a mouth, ears, and hair in one of five cuts.
  const head = new THREE.Group();
  head.position.y = 0.72;
  body.add(head);
  block(head, [0.27, 0.28, 0.26], [0, 0, 0], c.skin);
  block(head, [0.03, 0.08, 0.06], [-0.15, -0.01, 0.01], c.skinShade);
  block(head, [0.03, 0.08, 0.06], [0.15, -0.01, 0.01], c.skinShade);
  for (const side of [-1, 1]) {
    block(head, [0.06, 0.055, 0.01], [side * 0.065, 0.01, -0.131], c.white);
    block(head, [0.032, 0.045, 0.012], [side * 0.06, 0.008, -0.133], c.eye);
    block(head, [0.075, 0.018, 0.012], [side * 0.065, 0.062, -0.133], c.hair);
    block(head, [0.045, 0.03, 0.008], [side * 0.085, -0.045, -0.131], c.blush);
  }
  block(head, [0.035, 0.06, 0.03], [0, -0.025, -0.14], c.skinShade);
  block(head, [0.08, 0.018, 0.012], [0, -0.085, -0.133], c.lips);
  const cut = Math.floor(chance(seed + 3) * 5);
  if (cut !== 2) {
    block(head, [0.29, 0.07, 0.28], [0, 0.165, 0], c.hair);
    block(head, [0.2, 0.025, 0.2], [0.02, 0.205, -0.01], c.hairLit);
  }
  if (cut === 0) {
    // Short, with a little fringe.
    block(head, [0.29, 0.2, 0.06], [0, 0.06, 0.125], c.hair);
    block(head, [0.29, 0.045, 0.03], [0, 0.125, -0.13], c.hair);
    for (const side of [-1, 1]) block(head, [0.025, 0.12, 0.16], [side * 0.143, 0.09, 0.04], c.hair);
  } else if (cut === 1) {
    // Long, down to the shoulders.
    block(head, [0.3, 0.44, 0.07], [0, -0.05, 0.13], c.hair);
    for (const side of [-1, 1]) block(head, [0.035, 0.36, 0.2], [side * 0.15, -0.02, 0.04], c.hair);
    block(head, [0.29, 0.05, 0.03], [0, 0.12, -0.13], c.hair);
  } else if (cut === 2) {
    // Bald on top: just a band round the back and sides.
    block(head, [0.29, 0.12, 0.05], [0, 0.02, 0.125], c.hair);
    for (const side of [-1, 1]) block(head, [0.025, 0.1, 0.14], [side * 0.143, 0.03, 0.06], c.hair);
  } else if (cut === 3) {
    // Tied up in a bun.
    block(head, [0.29, 0.22, 0.06], [0, 0.05, 0.125], c.hair);
    kit.ball(head, 0.09, [0, 0.21, 0.1], c.hair);
    for (const side of [-1, 1]) block(head, [0.025, 0.16, 0.12], [side * 0.143, 0.07, 0.06], c.hair);
  } else {
    // Swept to one side.
    block(head, [0.29, 0.2, 0.06], [0, 0.06, 0.125], c.hair);
    block(head, [0.2, 0.07, 0.035], [-0.045, 0.115, -0.132], c.hair);
    for (const side of [-1, 1]) block(head, [0.025, 0.14, 0.18], [side * 0.143, 0.08, 0.03], c.hair);
  }

  // The arms: an upper arm from the shoulder and a forearm from the elbow. Standing, the front hand has something in
  // it, as the crew's does its device.
  const holds = pose === "stand" ? Math.floor(chance(seed + 4) * 4) : -1; // 0 a mug, 1 a folder, 2 headphones and a phone, 3 a tablet
  const shoulders: T.Object3D[] = [];
  const elbows: T.Object3D[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.245, 0.47, 0);
    shoulder.rotation.x = pose === "sofa" ? 0.35 : 0.03;
    shoulder.rotation.z = side * 0.04;
    block(shoulder, [0.11, 0.26, 0.12], [0, -0.11, 0], c.sleeve);
    const elbow = new THREE.Group();
    elbow.position.y = -0.24;
    elbow.rotation.x = pose === "sofa" ? 0.75 : 0.1;
    block(elbow, [0.1, 0.24, 0.11], [0, -0.1, 0], c.sleeveBack);
    block(elbow, [0.105, 0.035, 0.115], [0, -0.2, 0], outfit === 0 ? 0xffffff : c.uniformShade);
    block(elbow, [0.09, 0.09, 0.1], [0, -0.26, 0], c.skin);
    if (side === -1 && holds === 0) {
      tube(elbow, [0.04, 0.035], 0.09, [0, -0.3, -0.07], pick([0xd84a4a, 0xffffff, 0x4fae5a], seed + 5)).rotation.x = -1.45;
    } else if (side === -1 && holds === 1) {
      block(elbow, [0.04, 0.3, 0.24], [0.09, -0.2, -0.02], pick([0x8f6fd8, 0xe9963a, 0x3f6fd8], seed + 5));
    } else if (side === -1 && holds >= 2) {
      // A phone or a tablet, lying in the hand with its screen up.
      const w = holds === 2 ? 0.09 : 0.2;
      block(elbow, [w, w * 1.5, 0.018], [0, -0.28, -0.07], 0x2b313c);
      block(elbow, [w - 0.02, w * 1.5 - 0.03, 0.01], [0, -0.28, -0.082], 0x9ddcf2, "glow");
    }
    shoulder.add(elbow);
    body.add(shoulder);
    shoulders.push(shoulder);
    elbows.push(elbow);
  }
  if (holds === 2) {
    block(head, [0.31, 0.03, 0.05], [0, 0.215, 0.02], 0x2b2f36);
    for (const side of [-1, 1]) block(head, [0.045, 0.12, 0.11], [side * 0.165, 0, 0.02], 0x2b2f36);
  }
  if (pose === "sofa") {
    // A laptop open on their lap.
    block(group, [0.34, 0.02, 0.24], [0, hip + 0.085, -0.3], 0xb8bdc6);
    const lid = block(group, [0.34, 0.22, 0.015], [0, hip + 0.19, -0.43], 0xb8bdc6);
    lid.rotation.x = -0.25;
    const glow = kit.plate(group, [0.3, 0.18], [0, hip + 0.19, -0.42], pick(SCREENS, seed + 6));
    glow.rotation.x = -0.25;
  }
  return {
    group, pose, figure, body, head,
    shoulders: shoulders as [T.Object3D, T.Object3D],
    elbows: elbows as [T.Object3D, T.Object3D],
    hips: seated ? null : (hips as [T.Object3D, T.Object3D]),
    knees: seated ? null : (knees as [T.Object3D, T.Object3D]),
  };
}
