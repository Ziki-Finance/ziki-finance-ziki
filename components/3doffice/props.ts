import type * as T from "three";
import type { Kit } from "./furniture";
import type { Beat, Story } from "./story";

/** Machine output uses the same absolute time as the operator, including on a seek. */
export function machineProps(kit: Kit, story: Story, beats: Beat[]) {
  const { THREE, block, tube } = kit;
  const group = new THREE.Group();
  const coffee = story.furniture.find((prop) => prop.label === "Brew + water")!;
  const copier = story.furniture.find((prop) => prop.label === "Copy")!;
  const mug = new THREE.Group();
  group.add(mug);
  mug.position.set(coffee.x - 0.84, 0.89, coffee.z + 0.144);
  tube(mug, [0.061, 0.048], 0.126, [0, 0.063, 0], 0xffc15d);
  block(mug, [0.037, 0.062, 0.021], [0.063, 0.056, 0], 0xffc15d);
  const drip = tube(mug, [0.007, 0.007], 0.04, [0, 0.138, 0], 0x684431);
  const brew = beats.filter((b) => b.at.id === "CF" && b.action === "brew");
  const jobs = beats.filter((b) => b.copies);
  const paper = Array.from({ length: Math.max(0, ...jobs.map((b) => b.copies!)) }, (_, i) =>
    block(group, [0.275, 0.003, 0.364], [copier.x, 0.66 + i * 0.004, copier.z], 0xfffcf4));
  return {
    group,
    update(now: number) {
      const drink = brew.find((b) => now >= b.start + 1 && now <= b.end - 5);
      mug.scale.setScalar(drink ? 1 : 0);
      drip.scale.setScalar(drink && now >= drink.start + 4 && now < drink.start + 14 ? 1 : 0);
      const job = jobs.find((b) => now >= b.start + 4 && now < b.end - 6);
      paper.forEach((sheet, i) => {
        const t = job ? now - job.start - 4 - 1.8 * i : -1;
        sheet.scale.x = job && t >= 0 && i < job.copies! ? 0.275 : 0;
        sheet.position.x = copier.x + 0.28 + 0.34 * Math.min(1, Math.max(0, t));
      });
    },
  };
}

/** The hand supplies the position. Cancel its rotation so drinks remain level between sips. */
export function handProps(kit: Kit, group: T.Group, wrist: T.Object3D) {
  const { THREE, block, tube, ball } = kit;
  const grip = new THREE.Group();
  wrist.add(grip);
  const props = new Map<string, T.Group>();
  function prop(name: string, x: number, y: number, z: number) {
    const item = new THREE.Group();
    item.position.set(x, y, z);
    item.scale.setScalar(0);
    grip.add(item);
    props.set(name, item);
    return item;
  }
  const cup = prop("cup", 0.058, 0, -0.035);
  tube(cup, [0.061, 0.048], 0.126, [0, 0, 0], 0xffc15d);
  tube(cup, [0.056, 0.056], 0.005, [0, 0.063, 0], 0x683b22);
  block(cup, [0.037, 0.062, 0.021], [-0.063, 0, 0], 0xffc15d);
  const bottle = prop("bottle", 0.045, 0.015, 0);
  tube(bottle, [0.04, 0.04], 0.18, [0, 0, 0], 0x49b8cc);
  tube(bottle, [0.026, 0.04], 0.027, [0, 0.10, 0], 0xdeeef1);
  const sheet = prop("sheet", 0.104, 0.046, -0.028);
  block(sheet, [0.206, 0.24, 0.017], [0, 0, 0], 0xf6f2de);
  for (let i = 0; i < 5; i++)
    block(sheet, [0.15, 0.009, 0.002], [0, 0.07 - i * 0.025, 0.009], i ? 0x697995 : 0x20837a);
  const box = prop("box", 0.184, 0.052, -0.025);
  block(box, [0.34, 0.217, 0.245], [0, 0, 0], 0xc98d55);
  block(box, [0.048, 0.221, 0.248], [0, 0, 0], 0xf4ca86);
  block(box, [0.101, 0.078, 0.005], [0.087, 0.019, -0.124], 0xfffbec);
  const camera = prop("camera", 0.121, 0, 0);
  block(camera, [0.223, 0.123, 0.09], [0, 0, 0], 0x303952);
  tube(camera, [0.062, 0.057], 0.133, [0, 0, -0.089], 0x1d2535).rotation.x = Math.PI / 2;
  block(camera, [0.117, 0.075, 0.006], [0, 0, 0.046], 0x73cddc);
  const can = prop("can", 0.042, -0.135, -0.048);
  tube(can, [0.112, 0.102], 0.17, [0, 0, 0], 0x2d9c8b);
  tube(can, [0.019, 0.041], 0.226, [0, 0.029, -0.162], 0x2d9c8b).rotation.x = -1;
  for (const z of [-0.07, 0.07]) block(can, [0.022, 0.083, 0.02], [0, 0.11, z], 0x29685b);
  block(can, [0.022, 0.02, 0.16], [0, 0.15, 0], 0x29685b);
  const tray = prop("tray", 0.185, 0.012, -0.048);
  block(tray, [0.375, 0.026, 0.26], [0, 0, 0], 0x435f7a);
  for (const x of [-0.09, 0.09]) for (const z of [-0.056, 0.056])
    block(tray, [0.16, 0.077, 0.096], [x, 0.048, z], x < 0 ? 0xe9a551 : 0x63ac97);

  const bite = prop("bite", 0.04, 0, -0.03);
  for (const y of [-0.022, 0, 0.022]) block(bite, [0.105, 0.022, 0.081], [0, y, 0], y ? 0xefbd78 : 0x79ab49);
  const meal = new THREE.Group();
  group.add(meal);
  meal.position.set(0, 0.784, -0.54);
  tube(meal, [0.137, 0.104], 0.026, [0, 0, 0], 0xfff9ec);
  for (let i = 0; i < 4; i++)
    ball(meal, 0.036, [Math.cos(i * 1.57) * 0.061, 0.037, Math.sin(i * 1.57) * 0.061], [0xee8065, 0x91bd5d, 0xfcc85b, 0x68884a][i]!);
  const orientation = new THREE.Quaternion();
  let active: T.Group | undefined;
  return (name: string, angle: number, eating: boolean) => {
    meal.scale.setScalar(eating ? 1 : 0);
    const item = props.get(name);
    if (item !== active) {
      active?.scale.setScalar(0);
      item?.scale.setScalar(1);
      active = item;
    }
    if (!item) return;
    orientation.identity();
    for (let joint: T.Object3D | null = wrist; joint && joint !== group; joint = joint.parent)
      orientation.premultiply(joint.quaternion);
    grip.quaternion.copy(orientation).invert();
    item.rotation.x = angle;
  };
}
