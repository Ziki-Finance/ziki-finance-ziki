import type * as T from "three";
import { CREW_LOOKS, CREW_SIZE, type CrewPose } from "@/components/agent-robots/crew-rig";
import { chance, type Kit } from "./furniture";
import { portrait } from "./portrait";
import type { Bones, Motion } from "./motion";
import { HIP_HEIGHT, JOINTS, LEG } from "./skeleton";

type Role = "desk" | "sofa" | "stand";
const UNIT = HIP_HEIGHT / (CREW_SIZE.height - CREW_SIZE.hipY);

export type Person = {
  group: T.Group;
  pose: Role;
  head: T.Object3D;
  capture: () => void;
  animate: (pose: CrewPose, motion: Motion | undefined, t: number, seated: boolean, blend: number, typing: boolean) => void;
};

/** All roles use the same parent-relative chains. Local forward is -Z. */
export function person(kit: Kit, key: string, pose: Role, seed: number, seatY = 0.505): Person {
  const { THREE, tube, block } = kit;
  const c = CREW_LOOKS[key]!.colours;
  const group = new THREE.Group();
  function joint(parent: T.Object3D, x: number, y: number, z = 0) {
    const node = new THREE.Group();
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  }
  function oval(parent: T.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, colour: number) {
    const mesh = kit.ball(parent, 1, [x, y, z], colour);
    mesh.scale.set(w, h, d);
    return mesh;
  }
  const origin = joint(group, 0, HIP_HEIGHT);
  const Hips = joint(origin, 0, 0);
  const Spine = joint(Hips, 0, 0.045);
  const Spine1 = joint(Spine, 0, 0.11);
  const Spine2 = joint(Spine1, 0, 0.115);
  const Neck = joint(Spine2, 0, 0.162);
  const Head = joint(Neck, 0, 0.079);
  portrait(kit, Head, key);
  // Overlapping volumes let the waist bend without separating the shirt.
  oval(Hips, 0, 0.001, 0, 0.184, 0.099, 0.133, c.trousers);
  oval(Spine, 0, 0.087, 0, 0.185, 0.138, 0.132, c.uniformShade);
  oval(Spine1, 0, 0.045, 0, 0.19, 0.188, 0.139, c.uniform);
  oval(Spine2, 0, 0.036, 0, 0.211, 0.15, 0.14, c.uniform);
  tube(Neck, [0.072, 0.082], 0.18, [0, 0.013, 0], c.skinShade);
  const tie = chance(seed + 1) < 0.32;
  if (tie) oval(Spine2, 0, -0.024, -0.139, 0.027, 0.126, 0.015, c.mug);
  else for (const y of [0.049, -0.008]) kit.ball(Spine2, 0.012, [0, y, -0.139], c.collar);

  function side(sign: number) {
    oval(Spine2, sign * 0.052, 0.105, -0.11, 0.088, 0.029, 0.026, c.collar).rotation.z = sign * 0.76;
    const shoulder = joint(Spine2, sign * 0.103, 0.129);
    const arm = joint(shoulder, sign * 0.104, -0.012);
    const elbow = joint(arm, 0, -0.25);
    const wrist = joint(elbow, 0, -0.228);
    oval(arm, 0, -0.01, 0, 0.083, 0.085, 0.084, c.sleeve);
    tube(arm, [0.081, 0.061], 0.24, [0, -0.13, 0], c.sleeve);
    kit.ball(elbow, 0.063, [0, 0, 0], c.sleeve);
    tube(elbow, [0.062, 0.048], 0.213, [0, -0.105, 0], c.sleeve);
    tube(elbow, [0.055, 0.052], 0.039, [0, -0.197, 0], tie ? c.collar : c.uniformShade);
    oval(wrist, 0, -0.034, 0, 0.049, 0.072, 0.048, c.skin);
    oval(wrist, -sign * 0.036, -0.022, -0.026, 0.025, 0.039, 0.022, c.skinShade);
    if (sign < 0 && seed % 3 === 0) {
      tube(elbow, [0.054, 0.054], 0.025, [0, -0.214, 0], c.eye);
      kit.ball(elbow, 0.021, [-0.047, -0.214, 0], c.screen);
    }

    const thigh = joint(Hips, sign * 0.094, 0);
    const knee = joint(thigh, 0, -LEG);
    const foot = joint(knee, 0, -LEG);
    const toes = joint(foot, 0, -0.045, -0.106);
    tube(thigh, [0.089, 0.071], LEG, [0, -LEG / 2, 0], c.trousers);
    kit.ball(knee, 0.073, [0, 0, 0], c.trousers);
    tube(knee, [0.072, 0.058], LEG, [0, -LEG / 2, 0], c.trousers);
    tube(knee, [0.065, 0.064], 0.036, [0, -LEG + 0.03, 0], c.trousersBack);
    oval(foot, 0, -0.019, -0.028, 0.079, 0.058, 0.107, c.shoe);
    oval(foot, 0, -0.062, -0.036, 0.08, 0.018, 0.111, c.shoeBack);
    oval(toes, 0, 0.004, -0.018, 0.079, 0.039, 0.075, c.shoe);
    oval(toes, 0, -0.021, -0.018, 0.08, 0.014, 0.076, c.shoeBack);
    return { shoulder, arm, elbow, wrist, thigh, knee, foot, toes };
  }
  const left = side(-1), right = side(1);
  const bones: Bones = {
    Hips, Spine, Spine1, Spine2, Neck, Head,
    LeftShoulder: left.shoulder, LeftArm: left.arm, LeftForeArm: left.elbow, LeftHand: left.wrist,
    RightShoulder: right.shoulder, RightArm: right.arm, RightForeArm: right.elbow, RightHand: right.wrist,
    LeftUpLeg: left.thigh, LeftLeg: left.knee, LeftFoot: left.foot, LeftToeBase: left.toes,
    RightUpLeg: right.thigh, RightLeg: right.knee, RightFoot: right.foot, RightToeBase: right.toes,
  };
  if (pose === "sofa") {
    const lap = seatY + 0.174;
    block(group, [0.391, 0.022, 0.26], [0, lap, -0.3], c.laptop);
    kit.plate(group, [0.35, 0.16], [0, lap + 0.012, -0.32], "keys", true);
    block(group, [0.391, 0.25, 0.018], [0, lap + 0.125, -0.456], c.laptopShade).rotation.x = -0.23;
    kit.plate(group, [0.36, 0.22], [0, lap + 0.125, -0.444], "screenCode").rotation.x = -0.23;
    oval(group, 0, lap + 0.125, -0.468, 0.029, 0.029, 0.008, c.white);
  }
  const joints = JOINTS.map((name) => bones[name]);
  const previous = joints.map((b) => b.quaternion.clone());
  const position = Hips.position.clone();
  const sides = [left, right];

  return {
    group, pose, head: Head,
    capture() {
      position.copy(Hips.position);
      joints.forEach((b, i) => previous[i]!.copy(b.quaternion));
    },
    animate(p, motion, t, seated, blend, typing) {
      if (!motion || seated) {
        for (const bone of joints) bone.quaternion.identity();
        Hips.position.set(0, seated ? seatY + 0.075 - HIP_HEIGHT : p.bob * UNIT, 0);
        Hips.rotation.y = p.turn ?? 0;
        Spine.rotation.set(-p.torso * 0.45, 0, p.sway ?? 0);
        Spine1.rotation.x = -p.torso * 0.55;
        Neck.rotation.x = -p.head * 0.4;
        Head.rotation.set(-p.head * 0.6, p.headTurn ?? 0, 0);
        sides.forEach(({ arm, elbow, wrist, thigh, knee, foot }, i) => {
          const sign = i ? 1 : -1;
          const hip = seated ? Math.acos((seatY + 0.075 - LEG - 0.08) / LEG) : -(i ? p.backHip : p.frontHip);
          thigh.rotation.set(hip, 0, sign * ((i ? p.backLegOut : p.frontLegOut) ?? 0));
          knee.rotation.x = seated ? -hip : -(i ? p.backKnee : p.frontKnee);
          foot.rotation.x = -hip - knee.rotation.x;
          arm.rotation.set(-(i ? p.backShoulder : p.frontShoulder), 0, sign * (0.04 + ((i ? p.backArmOut : p.frontArmOut) ?? 0)));
          elbow.rotation.x = -(i ? p.backElbow : p.frontElbow);
          if (seated && typing) {
            const sofa = pose === "sofa";
            const tap = Math.max(0, sign * Math.sin(t * Math.PI * 8));
            arm.rotation.set(sofa ? 0.18 : 0.67, sign * (sofa ? 0.39 : 0.25), 0, "YXZ");
            elbow.rotation.x = (sofa ? 1.12 : 1.13) + 0.07 * tap;
            wrist.rotation.x = -0.2 - 0.2 * tap;
          }
        });
      }
      motion?.apply(bones, t, seated, group.position.y > 0.7);
      if (blend < 1) {
        const weight = 1 - blend * blend * (3 - 2 * blend);
        Hips.position.lerp(position, weight);
        joints.forEach((b, i) => b.quaternion.slerp(previous[i]!, weight));
      }
    },
  };
}
