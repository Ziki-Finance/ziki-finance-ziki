import type * as T from "three";
import { bin, bookshelf, cabinet, chair, chance, coffeeStation, coffeeTable, copier, desk, partition, rug, sofa, tree, windowPane, type Kit } from "./furniture";
import type { Story } from "./story";

export const WALL_H = 2.7;

function lunchTable(kit: Kit, w: number, d: number) {
  const { THREE, block, tube } = kit;
  const g = new THREE.Group();
  block(g, [w, 0.065, d], [0, 0.73, 0], 0xe7b57d);
  block(g, [w - 0.08, 0.065, d - 0.08], [0, 0.675, 0], 0xad6d46);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      block(g, [0.06, 0.68, 0.06], [x * (w / 2 - 0.09), 0.34, z * (d / 2 - 0.09)], 0x455373);
      block(g, [0.49, 0.006, 0.315], [x * 0.5, 0.766, z * 0.188], 0x4a9d97);
    }
  }
  block(g, [0.16, 0.09, 0.105], [0, 0.813, 0], 0xef805d);
  for (let i = 0; i < 4; i++)
    block(g, [0.133, 0.125, 0.009], [0, 0.862, (i - 2) * 0.018], 0xfffdf0).rotation.x = (i - 2) * 0.14;
  tube(g, [0.087, 0.07], 0.13, [0, 0.83, 0.2], 0x296f79);
  for (let i = 0; i < 5; i++)
    kit.ball(g, 0.047, [Math.cos(i * 1.26) * 0.065, 0.91, 0.2 + Math.sin(i * 1.26) * 0.065], 0x79bb72);
  return g;
}

function lunchSeat(kit: Kit) {
  const g = new kit.THREE.Group();
  kit.block(g, [0.46, 0.065, 0.42], [0, 0.47, 0], 0x268880);
  for (const side of [-1, 1]) {
    for (const z of [-0.16, 0.16])
      kit.block(g, [0.035, 0.455, 0.035], [side * 0.183, 0.228, z], 0x435373);
    kit.block(g, [0.033, 0.34, 0.033], [side * 0.183, 0.64, 0.2], 0x435373);
  }
  kit.block(g, [0.45, 0.17, 0.044], [0, 0.795, 0.2], 0x36a69a);
  return g;
}

/** All walking targets, including loaned seats, use the same room coordinates as the furniture. */
export function furnish(kit: Kit, room: T.Group, story: Story, lit: Set<string>) {
  const chairs = new Map<string, T.Group>();
  function put(group: T.Group, x: number, z: number, rotation = 0) {
    group.position.set(x, 0, z);
    group.rotation.y = rotation;
    room.add(group);
    return group;
  }
  put(rug(kit, 2, 3), 2.1, 3.9);
  put(rug(kit, 3.4, 2.6), 2.9, 10.9);
  // A low mat marks the delivery threshold on the cutaway side of the room.
  put(rug(kit, 0.85, 1.15), story.width - 0.5, 2.75);
  const drawers = new Set(["D2", "D3", "D5", "D10", "D11"]);
  story.furniture.forEach(({ kind, x, z, w, d, label, rot, tall }, i) => {
    const across = w > d;
    switch (kind) {
      case "glass": put(windowPane(kit), x, z, across ? 0 : Math.PI / 2); break;
      case "wall":
        put(partition(kit, Math.max(w, d), tall, i * 13 + 2),
          across ? x - w / 2 : x, across ? z : z - d / 2, across ? 0 : -Math.PI / 2);
        break;
      case "desk":
        put(desk(kit, { drawers: drawers.has(label) ? 1 : -1, seed: i * 7 + 1, on: lit.has(label) }),
          x, z, story.stations.get(label)!.rot);
        break;
      case "lunch": put(lunchTable(kit, w, d), x, z); break;
      case "sofa": put(sofa(kit), x, z, rot + Math.PI); break;
      case "table": put(coffeeTable(kit), x, z); break;
      case "shelf": put(bookshelf(kit, i * 17 + 3), x, z, across ? 0 : -Math.PI / 2); break;
      case "cabinet": put(cabinet(kit, i), x, z, across ? 0 : Math.PI / 2); break;
      case "plant": put(tree(kit, i), x, z); break;
      case "machine": put(label === "Copy" ? copier(kit) : coffeeStation(kit), x, z); break;
      case "bin": put(bin(kit), x, z); break;
      case "spareChair":
        kit.block(put(chair(kit, true), x, z, Math.PI), [0.34, 0.2, 0.3], [0, 0.59, 0], 0xd9a45a);
        break;
    }
  });
  for (const seat of story.stations.values()) {
    if (!seat.seat || seat.id.startsWith("S")) continue;
    const model = seat.id.startsWith("L") ? lunchSeat(kit) : chair(kit, chance(Number(seat.id.slice(1)) + 39) > 0.4);
    chairs.set(seat.id, put(model, seat.x, seat.z, seat.rot));
  }
  return chairs;
}
