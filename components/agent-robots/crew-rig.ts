/**
 * The jointed crew's characters and joints (#dock-others), shared by their PixiJS drawing (pixi-crew.ts) and their
 * animations (crew-animations.ts). A pose is the joints' angles; animating is changing them over time.
 */

import type { Shape } from "@/components/agent-robots/crew-shapes";

/** Flat colours, no outlines: each part has one base colour and, where it turns away, one darker shade. */
export type CrewColours = {
  skin: number;
  skinShade: number;
  blush: number;
  hair: number;
  hairLit: number;
  white: number;
  eye: number;
  lips: number;
  uniform: number; // lit side
  uniformShade: number; // shaded side
  collar: number;
  sleeve: number;
  sleeveBack: number;
  trousers: number;
  trousersBack: number;
  shoe: number;
  shoeBack: number;
  device: number;
  screen: number;
  shadow: number;
  deskTop: number;
  deskLeg: number;
  laptop: number;
  laptopShade: number;
  mug: number;
  chair: number;
  chairShade: number;
};

/** A character (crew-looks.ts): their body's colours, their head as shapes, and the soft colour behind their avatar. */
export type CrewLook = { colours: CrewColours; head: Shape[]; frame: number };

export { CREW_LOOKS, CREW_LOOK_LIST, type CrewLookName } from "@/components/agent-robots/crew-looks";

/** The figure's box, in drawing units, and where its hips sit in it. A big head on a small body. */
export const CREW_SIZE = { width: 32, height: 60, hipX: 16, hipY: 41 } as const;

/** Joint angles in radians. A limb points down at 0; a negative angle swings it forward (to the right). */
export type CrewPose = {
  /** The whole body's lift (a step's bob, a breath). */
  bob: number;
  torso: number;
  head: number;
  /** The front arm and leg are the viewer's left ones; the back ones are drawn behind the body. */
  frontShoulder: number;
  frontElbow: number;
  backShoulder: number;
  backElbow: number;
  frontHip: number;
  frontKnee: number;
  backHip: number;
  backKnee: number;
};
