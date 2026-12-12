/** Parent-first order, shared by the FBX baker and office. Left is the crew's front side. */
export const JOINTS = [
  "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
  "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
  "RightShoulder", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
  "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
] as const;
export type Joint = typeof JOINTS[number];
export const FRAME_SIZE = 3 + JOINTS.length * 4; // millimetres, then signed unit quaternions
export const HIP_HEIGHT = 0.81;
export const LEG = 0.365;
export const MOTION_VERSION = 1;

export type Take = {
  name: string;
  duration: number;
  frames: number;
  offset: number;
  travel: [number, number];
};
