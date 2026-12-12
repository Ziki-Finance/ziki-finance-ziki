/**
 * pnpm exec tsx scripts/dev/office-motion.ts <path to feminine/fbx>
 * Source: Ready Player Me Animation Library, c841f8ba6f290b62fa0a3c19dddd0e5e8444f1e5.
 * Used by permission for Ziki. Keep source FBXs outside the app.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AnimationMixer, LoopOnce, Quaternion, Texture, TextureLoader, Vector3 } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { FRAME_SIZE, JOINTS, LEG, MOTION_VERSION, type Take } from "../../components/3doffice/skeleton";

const directory = process.argv[2];
if (!directory) throw new Error("Supply the feminine/fbx directory, with Git LFS objects downloaded.");

// Only read the bind transforms from the reference avatar. Discard its embedded textures.
Object.assign(globalThis, { window: { URL: { createObjectURL: () => "" } } });
TextureLoader.prototype.load = () => new Texture();
function load(path: string) {
  const bytes = readFileSync(join(directory, path));
  if (bytes.length < 200) throw new Error("Missing Git LFS object: " + path);
  const scene = new FBXLoader().parse(Uint8Array.from(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  return scene;
}

const rest = load("Feminine_TPose.fbx");
const facing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
const down = new Vector3(0, -1, 0);
const bind = JOINTS.map((name) => {
  const bone = rest.getObjectByName(name)!;
  // FBX limbs run down local +Y in a T pose. In our neutral pose they all hang
  // down -Y. Keep forearm twist and the small rest angles between leg segments.
  const axis = /Arm$|Hand$|Leg$/.test(name)
    ? new Quaternion().setFromUnitVectors(down, new Vector3(0, 1, 0).applyQuaternion(bone.getWorldQuaternion(new Quaternion())))
    : new Quaternion();
  return bone.getWorldQuaternion(new Quaternion()).invert().multiply(axis).multiply(facing.clone().invert());
});
const height = rest.getObjectByName("Hips")!.getWorldPosition(new Vector3()).y;
const scale = LEG / rest.getObjectByName("LeftLeg")!.position.length();
const takes: Take[] = [];
const chunks: Buffer[] = [];
let offset = 0;

for (const category of ["idle", "dance", "expression", "locomotion"]) {
  for (const file of readdirSync(join(directory, category)).filter((f) => /\.fbx$/i.test(f)).sort()) {
    const scene = load(join(category, file));
    const clip = scene.animations[0]!;
    const mixer = new AnimationMixer(scene);
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    const bones = JOINTS.map((name) => scene.getObjectByName(name)!);
    const parents = bones.map((b) => bones.indexOf(b.parent!));
    if (parents.some((p, i) => i > 0 && (p < 0 || p >= i))) throw new Error("Unexpected skeleton in " + file);
    const world = bones.map(() => new Quaternion());
    const local = new Quaternion();
    const root = new Vector3();
    const duration = clip.duration;
    const frames = 1 + Math.ceil(duration * (category === "idle" ? 15 : 24));
    const data = new Int16Array(frames * FRAME_SIZE);
    const sample = (t: number) => {
      mixer.setTime(t);
      scene.updateMatrixWorld(true);
      return bones[0]!.getWorldPosition(root).applyQuaternion(facing);
    };
    const start = sample(0).clone();
    // LoopOnce stops at the end. Sample just inside the last frame for travel.
    const delta = sample(Math.max(0, duration - 0.00001)).clone().sub(start);
    const travel: [number, number] = category === "locomotion" ? [delta.x * scale, delta.z * scale] : [0, 0];
    let cursor = 0;
    for (let frame = 0; frame < frames; frame++) {
      const u = frame / (frames - 1);
      sample(duration * u);
      data[cursor++] = Math.round(((root.x - start.x) * scale - u * travel[0]) * 1000);
      data[cursor++] = Math.round((root.y - height) * scale * 1000);
      data[cursor++] = Math.round(((root.z - start.z) * scale - u * travel[1]) * 1000);
      bones.forEach((bone, i) => {
        const q = bone.getWorldQuaternion(world[i]!).premultiply(facing).multiply(bind[i]!);
        local.copy(q);
        if (i) local.premultiply(world[parents[i]!]!.clone().invert());
        for (const v of local.normalize().toArray()) data[cursor++] = Math.round(v * 32767);
      });
    }
    const name = file.slice(0, -4);
    takes.push({ name, duration, frames, offset, travel });
    chunks.push(Buffer.from(data.buffer));
    offset += data.length;
    console.log(name, duration.toFixed(2), travel.map((v) => v.toFixed(2)).join(", "));
  }
}

// A length-prefixed, word-aligned directory followed by interleaved pose frames.
const header = Buffer.from(JSON.stringify({ version: MOTION_VERSION, takes }));
const prefix = Buffer.alloc(4 + header.length + header.length % 2);
prefix.writeUInt32LE(header.length);
header.copy(prefix, 4);
writeFileSync("public/office-motion.bin", Buffer.concat([prefix, ...chunks]));
