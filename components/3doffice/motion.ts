import type * as T from "three";
import { BASE_PATH } from "@/lib/base-path";
import { FRAME_SIZE, JOINTS, MOTION_VERSION, type Take, type Joint } from "./skeleton";

export type Bones = Record<Joint, T.Object3D>;
export type Motion = Take & {
  apply: (bones: Bones, time: number, seated: boolean, onDesk: boolean) => void;
};

export async function loadMotions(THREE: typeof T, signal: AbortSignal) {
  const response = await fetch(`${BASE_PATH}/office-motion.bin`, { signal });
  if (!response.ok) throw new Error("Office motion unavailable");
  const buffer = await response.arrayBuffer();
  const length = new DataView(buffer).getUint32(0, true);
  const { takes, version }: { takes: Take[]; version: number } =
    JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  if (version !== MOTION_VERSION) throw new Error("Incompatible office motion");
  const data = new Int16Array(buffer, 4 + length + length % 2);
  const next = new THREE.Quaternion();
  const read = (q: T.Quaternion, i: number) =>
    q.set(data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!).normalize();
  return takes.map((take): Motion => ({
    ...take,
    apply(bones, time, seated, onDesk) {
      const cursor = Math.min(1, Math.max(0, time / take.duration)) * (take.frames - 1);
      const frame = Math.min(take.frames - 2, Math.floor(cursor));
      const k = cursor - frame;
      const start = take.offset + FRAME_SIZE * frame;
      const position = (i: number) => (data[start + i]! * (1 - k) + data[start + FRAME_SIZE + i]! * k) / 1000;
      // Preserve the chair contact during conversations. Keep the centre of
      // gravity over the table even for dance takes with travelling steps.
      if (!seated) {
        const radius = onDesk ? 0.18 : 0.38;
        const x = position(0), z = position(2);
        const scale = radius / Math.max(radius, Math.hypot(x, z));
        bones.Hips.position.set(x * scale, position(1), z * scale);
      }
      JOINTS.forEach((name, j) => {
        if (seated && (name === "Hips" || /Leg|Foot|Toe/.test(name))) return;
        const i = start + 3 + j * 4;
        read(bones[name].quaternion, i).slerp(read(next, i + FRAME_SIZE), k);
      });
    },
  }));
}
