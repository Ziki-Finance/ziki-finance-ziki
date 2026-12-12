import type * as T from "three";

/**
 * The 3D office's furniture (#1723), each built from a few boxes and cylinders, with small drawn pictures
 * for what is too fine to build (a screen's contents, a keyboard's keys). Everything is made facing the back right
 * wall (-z): a desk's sitter is on its +z side, looking -z.
 */

type Vec = [number, number, number];
type Finish = "lit" | "glow" | "glass";
type Picture = "screenWindow" | "screenDoc" | "screenCode" | "screenChart" | "keys" | "globe"
  | "calendar" | "landscape" | "skyline" | "board" | "print";

/** Shared shapes and paints, so a whole office is a few geometries and materials. */
export type Kit = {
  THREE: typeof T;
  block: (parent: T.Object3D, size: Vec, at: Vec, color: number, finish?: Finish) => T.Mesh;
  tube: (parent: T.Object3D, radius: [number, number], height: number, at: Vec, color: number, sides?: number) => T.Mesh;
  ball: (parent: T.Object3D, radius: number, at: Vec, color: number) => T.Mesh;
  /** A picture on a flat card, facing +z, or lying face up when `flat`. */
  plate: (parent: T.Object3D, size: [number, number], at: Vec, picture: Picture, flat?: boolean) => T.Mesh;
  portrait: (parent: T.Object3D, key: string, draw: (ctx: CanvasRenderingContext2D) => void) => void;
  dispose: () => void;
};

function draw(picture: Picture, ctx: CanvasRenderingContext2D, s: number): void {
  const lines = (x: number, y: number, widths: number[], color: string, h = 5, gap = 10) => {
    ctx.fillStyle = color;
    widths.forEach((w, i) => ctx.fillRect(x, y + i * gap, w, h));
  };
  const fill = (colour: string, x = 0, y = 0, w = s, h = s) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
  };
  if (picture === "skyline" || picture === "landscape") {
    const city = picture === "skyline";
    const sky = ctx.createLinearGradient(0, 0, 0, s);
    sky.addColorStop(0, city ? "#72b7ed" : "#f36a56");
    sky.addColorStop(1, city ? "#e4faff" : "#ffda73");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, s, s);
    if (city) {
      for (let i = 0; i < 9; i++) {
        const top = 69 + chance(i) * 46;
        fill(i % 2 ? "#96bddf" : "#afd1ed", i * 16, top, 17, 72);
        for (let y = top + 5; y < s; y += 9) {
          fill("#d7eef8", i * 16 + 3, y, 4, 5);
          fill("#d7eef8", i * 16 + 10, y, 4, 5);
        }
      }
      ctx.rotate(0.5);
      for (const x of [36, 54, 139]) fill("rgba(255,255,255,0.42)", x, -90, x === 54 ? 4 : 12, 240);
    } else {
      ctx.fillStyle = "#fff1bd";
      ctx.beginPath();
      ctx.arc(82, 44, 21, 0, Math.PI * 2);
      ctx.fill();
      ["#c56284", "#813e7d", "#37306a"].forEach((colour, i) => {
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.moveTo(0, s);
        for (let x = 0; x <= s; x += 16) ctx.lineTo(x, 65 + i * 21 - Math.cos(x / 23 + i * 3) * 18);
        ctx.lineTo(s, s);
        ctx.fill();
      });
    }
  } else if (picture === "calendar") {
    fill("#fffdf4");
    fill("#e95346", 0, 0, s, 26);
    for (let i = 0; i < 35; i++) {
      const x = 9 + (i % 7) * 16, y = 36 + Math.floor(i / 7) * 17;
      fill(i === 16 ? "#ee594d" : i % 7 > 4 ? "#dab7ad" : "#79869f", x, y, 10, 10);
    }
    for (const x of [17, 42, 77, 102]) fill("#354266", x, 0, 6, 12);
  } else if (picture === "board") {
    fill("#f8f6ea");
    for (let i = 0; i < 3; i++) {
      const x = 5 + i * 41;
      fill("#657991", x, 10, 30, 5);
      fill("#c7cdd7", x, 20, 36, 2);
      for (let j = 0; j < 3 - i; j++) {
        const y = 27 + j * 32;
        fill(["#ffcc52", "#75d7ab", "#ff9178"][(i + j) % 3]!, x + 1, y, 29, 27);
        lines(x + 4, y + 5, [20, 16, 11], "#665959", 2, 5);
      }
    }
  } else if (picture === "print") {
    fill("#fffcf2");
    fill("#257b9b", 9, 10, 68, 11);
    lines(10, 30, [100, 91, 103, 76], "#8f999f", 4, 8);
    for (let i = 0; i < 5; i++) fill(i % 2 ? "#4eb09e" : "#e8814d", 14 + i * 21, 95 - i * 7, 13, 14 + i * 7);
  } else if (picture === "screenWindow") {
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
    block: (parent, size, at, color, finish = "lit") => {
      const mesh = add(parent, shape("box", () => new THREE.BoxGeometry()), at, color, finish);
      mesh.scale.set(...size);
      return mesh;
    },
    tube: (parent, [top, bottom], height, at, color, sides = 12) =>
      add(parent, shape(`c${top}:${bottom}:${height}:${sides}`, () => new THREE.CylinderGeometry(top, bottom, height, sides)), at, color, "lit"),
    ball: (parent, radius, at, color) => add(parent, shape(`s${radius}`, () => new THREE.SphereGeometry(radius, 16, 12)), at, color, "lit"),
    plate: (parent, size, at, picture, flat = false) => {
      const mesh = new THREE.Mesh(shape(`p${size.join(":")}`, () => new THREE.PlaneGeometry(...size)), pictured(picture));
      mesh.position.set(...at);
      if (flat) mesh.rotation.x = -Math.PI / 2;
      parent.add(mesh);
      return mesh;
    },
    portrait: (parent, key, paintHead) => {
      // Project the same vector artwork as the agent bar onto a convex face.
      // Keep the transparent margin for ears, hats, long hair and whiskers.
      const surface = shape("portrait", () => {
        const face = new THREE.PlaneGeometry(1.2, 1.2, 40, 40);
        const points = face.getAttribute("position");
        for (let i = 0; i < points.count; i++) {
          const r = Math.hypot(points.getX(i) / 0.28, points.getY(i) / 0.315);
          points.setZ(i, 0.022 + 0.222 * Math.sqrt(Math.max(0, 1 - r * r)));
        }
        face.computeVertexNormals();
        return face;
      });
      const id = "head:" + key;
      if (!materials.has(id)) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.scale(256 / 40, 256 / 40);
          ctx.translate(20, 35);
          paintHead(ctx);
        }
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        textures.push(map);
        materials.set(id, new THREE.MeshBasicMaterial({ map, alphaTest: 0.42 }));
      }
      const mesh = new THREE.Mesh(surface, materials.get(id)!);
      mesh.rotation.y = Math.PI;
      // The clear margin is much wider than the head. Pick the skull underneath.
      mesh.raycast = () => {};
      parent.add(mesh);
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
  const mx = -drawers * 0.085;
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
  // Cooling slots and a maker's plate on the backs facing the aisle.
  const crt = chance(seed + 1) > 0.45;
  const rear = crt ? -0.382 : -0.2;
  for (let i = 0; i < 5; i++)
    block(g, [0.014, 0.063, 0.008], [mx - 0.104 + i * 0.028, crt ? 1.1 : 1.21, rear], METAL);
  block(g, [0.09, 0.046, 0.009], [mx + 0.07, 1.035, rear], 0x505973);
  // The keyboard, with its keys, and the mouse on its mat.
  block(g, [0.44, 0.022, 0.16], [0, 0.776, 0.225], 0xb9bfd1);
  plate(g, [0.42, 0.14], [0, 0.788, 0.225], "keys", true);
  block(g, [0.2, 0.008, 0.17], [mx + 0.36 * drawers, 0.769, 0.21], chance(seed + 9) > 0.5 ? 0x3f6fd8 : 0x3fa56a);
  kit.ball(g, 0.041, [mx + 0.36 * drawers, 0.78, 0.21], 0xffffff).scale.set(0.72, 0.5, 1.22);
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
    tube(g, [0.034, 0.034], 0.004, [mugX, 0.856, 0.24], 0x624133);
    block(g, [0.015, 0.05, 0.04], [mugX + 0.045, 0.81, 0.24], 0xe8e8e8);
  }
  if (chance(seed + 10) > 0.4) {
    block(g, [0.17, 0.04, 0.2], [drawers * 0.3, 0.785, -0.22], 0x51627f);
    block(g, [0.05, 0.035, 0.2], [drawers * 0.3 - 0.06, 0.82, -0.22], 0x3d4b63);
    for (let i = 0; i < 9; i++)
      block(g, [0.02, 0.01, 0.023], [drawers * 0.3 + 0.027 * (i % 3), 0.808, -0.245 + 0.032 * Math.floor(i / 3)], 0xc9d3e6);
  }
  // One side holds a pen cup or a spiral notebook. Leave the drawer side clear for a visitor.
  const x = -drawers * 0.531;
  if (chance(seed + 11) < 0.46) {
    tube(g, [0.065, 0.054], 0.12, [x, 0.825, 0.207], 0x427597);
    for (let i = -1; i <= 1; i++) {
      const pen = tube(g, [0.009, 0.009], 0.16, [x + i * 0.031, 0.907, 0.204 + i * 0.01], BOOKS[i + 2]!);
      pen.rotation.z = -i * 0.24;
    }
  } else {
    const notebook = new THREE.Group();
    notebook.position.set(x, 0.765, 0.19);
    notebook.rotation.y = 0.17 * drawers;
    g.add(notebook);
    block(notebook, [0.222, 0.027, 0.268], [0, 0.014, 0], pick(BOOKS, seed + 7));
    plate(notebook, [0.19, 0.24], [0, 0.029, 0], "print", true);
    for (let i = 0; i < 5; i++) block(notebook, [0.045, 0.014, 0.012], [-0.093, 0.031, i * 0.045 - 0.09], METAL);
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
  kit.ball(g, 1, [0, 0.87, 0.239], cloth).scale.set(0.255, 0.295, 0.065);
  for (const y of [0.78, 0.835, 0.89])
    block(g, [0.23, 0.013, 0.018], [0, y, 0.296], clothLit);
  block(g, [0.06, 0.32, 0.04], [0, 0.627, 0.302], 0x4b5260);
  kit.ball(g, 1, [0, 0.87, 0.196], clothLit).scale.set(0.212, 0.241, 0.046);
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
    const wheel = tube(g, [0.036, 0.036], 0.05, [Math.sin(a) * 0.3, 0.036, Math.cos(a) * 0.3], 0x2f343c);
    wheel.rotation.set(0, a, Math.PI / 2, "YXZ");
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
  if (!tall && length > 2.1) {
    // The cork display faces the aisle, with pinned printouts on the far side.
    const x = length * 0.72;
    block(g, [0.69, 0.46, 0.025], [x, 0.766, 0.043], METAL);
    plate(g, [0.64, 0.41], [x, 0.766, 0.057], "board");
    plate(g, [0.24, 0.32], [x, 0.77, -0.034], "print").rotation.y = Math.PI;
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
    plate(g, [0.36, 0.28], [length * 0.2, 1.2, 0.052], "landscape");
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
  if (seed % 2 === 0) {
    // A trained umbrella tree with three spreading branches.
    for (let i = -1; i <= 1; i++) {
      const crown = y + 0.44 - Math.abs(i) * 0.27;
      tube(g, [0.023, 0.039], 0.5, [i * 0.146, crown - 0.175, 0], 0x86552e).rotation.z = -i * 0.78;
      ball(g, 0.27, [i * 0.298, crown, 0], 0x25844c).scale.set(1.19, 0.47, 1.08);
      ball(g, 0.19, [i * 0.298 - 0.056, crown + 0.072, 0.026], 0x42b859).scale.set(1.18, 0.49, 1.16);
    }
    return g;
  }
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
  block(g, [w, 0.02, d], [0, 0.012, 0], 0x186856).castShadow = false;
  block(g, [w - 0.12, 0.004, d - 0.12], [0, 0.024, 0], 0x91dd9a).castShadow = false;
  block(g, [w - 0.19, 0.004, d - 0.19], [0, 0.028, 0], 0x27a568).castShadow = false;
  for (let i = 1; i < 7; i++) block(g, [w - 0.28, 0.004, 0.045], [0, 0.032, -d / 2 + (d * i) / 7], 0x50c985).castShadow = false;
  for (const sign of [-1, 1]) for (let i = 1; i < 22; i++)
    block(g, [0.046, 0.012, 0.081], [w * (i / 22 - 0.5), 0.012, sign * (d / 2 + 0.036)], 0xc3e6ba).castShadow = false;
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
  kit.plate(g, [0.226, 0.289], [-0.24, 0.444, 0.02], "landscape", true).rotation.set(-Math.PI / 2, 0.3, 0, "YXZ");
  for (let i = 0; i < 3; i++)
    block(g, [0.3, 0.034, 0.35], [0.11, 0.194 + 0.035 * i, 0], BOOKS[i]!).rotation.y = 0.08 * i;
  return g;
}

/** Refreshment counter, leaving the aisle behind the lounge open. */
export function coffeeStation(kit: Kit): T.Group {
  const { THREE, block, tube, ball } = kit;
  const g = new THREE.Group();
  block(g, [1.71, 0.79, 0.56], [-0.31, 0.4, 0], 0x466492);
  block(g, [1.79, 0.056, 0.642], [-0.31, 0.813, 0], 0xdca670);
  for (let i = 0; i < 3; i++) {
    const x = -0.87 + i * 0.56;
    block(g, [0.521, 0.653, 0.022], [x, 0.409, 0.282], 0x749bd1);
    block(g, [0.19, 0.023, 0.036], [x, 0.66, 0.306], 0xd5e5f4);
    // A row of cups, each with a little ear and dark coffee inside.
    const cupX = -0.357 + i * 0.18;
    const colour = [0xffc457, 0xf3f0e2, 0xe16552][i]!;
    tube(g, [0.071, 0.052], 0.133, [cupX, 0.909, 0.09], colour);
    tube(g, [0.059, 0.059], 0.004, [cupX, 0.976, 0.09], 0x653724);
    block(g, [0.036, 0.068, 0.029], [cupX + 0.073, 0.91, 0.09], colour);
  }
  // Espresso machine, drip tray, portafilter and hopper.
  block(g, [0.46, 0.39, 0.25], [-0.839, 1.04, -0.079], 0x35405c);
  block(g, [0.5, 0.156, 0.45], [-0.839, 1.19, 0], 0xca5346);
  block(g, [0.46, 0.044, 0.23], [-0.839, 0.868, 0.153], METAL);
  tube(g, [0.083, 0.063], 0.077, [-0.84, 1.082, 0.133], 0x29324a);
  block(g, [0.21, 0.033, 0.037], [-0.723, 1.083, 0.133], 0x29324a);
  tube(g, [0.141, 0.094], 0.156, [-0.84, 1.343, -0.04], 0x795141);
  tube(g, [0.145, 0.145], 0.024, [-0.84, 1.427, -0.04], 0x29324a);
  for (let i = 0; i < 3; i++) ball(g, 0.024, [-0.97 + i * 0.083, 1.19, 0.227], i ? 0xf5ebcc : 0x72e0ab);
  // Tea tins, then the water cooler with ribbed bottle and two taps.
  for (let i = 0; i < 2; i++) {
    tube(g, [0.089, 0.089], 0.203, [0.301, 0.944, i * 0.23 - 0.132], i ? 0x4ab795 : 0xf7cb62);
    tube(g, [0.094, 0.094], 0.03, [0.301, 1.059, i * 0.23 - 0.132], CREAM);
  }
  block(g, [0.467, 0.936, 0.472], [0.926, 0.47, 0], 0xecf2fa);
  block(g, [0.333, 0.268, 0.018], [0.926, 0.651, 0.24], 0x425475);
  for (const i of [-1, 1]) block(g, [0.055, 0.105, 0.082], [0.926 + i * 0.086, 0.754, 0.269], i < 0 ? 0xda5245 : 0x4f87d2);
  tube(g, [0.19, 0.08], 0.158, [0.926, 1.014, 0], 0x66b2e2);
  tube(g, [0.19, 0.19], 0.309, [0.926, 1.245, 0], 0x75c7ee);
  for (const y of [1.119, 1.34, 1.387]) tube(g, [0.199, 0.199], 0.025, [0.926, y, 0], 0x559acb);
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
  kit.plate(g, [0.27, 0.37], [0.62, 0.656, 0], "print", true);
  block(g, [0.42, 0.095, 0.034], [-0.086, 0.753, 0.359], 0x464e66);
  block(g, [0.36, 0.012, 0.2], [-0.086, 0.747, 0.463], 0xffffff).rotation.x = 0.13;
  for (let i = 0; i < 6; i++)
    block(g, [0.012, 0.115, 0.016], [0.432, 0.397, -0.224 + i * 0.045], 0x7d8290);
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
  kit.plate(g, [1.58, 1.13], [0, 1.62, 0.055], "skyline");
  // Recessed trim, mullions and blind cord.
  block(g, [1.78, 0.1, 0.12], [0, 2.26, 0.073], 0xc3cae0);
  for (const y of [2.16, 2.11, 2.06])
    block(g, [1.64, 0.021, 0.09], [0, y, 0.112], 0xf0f1f8).rotation.x = 0.3;
  block(g, [0.011, 0.56, 0.011], [0.75, 1.96, 0.156], METAL);
  kit.ball(g, 0.021, [0.75, 1.68, 0.156], 0x4a5876);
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
