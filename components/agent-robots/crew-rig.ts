/**
 * The jointed crew's characters and joints (#dock-others), shared by their PixiJS drawing (pixi-crew.ts) and their
 * animations (crew-animations.ts). A pose is the joints' angles; animating is changing them over time.
 */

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

const SHARED = {
  white: 0xffffff,
  eye: 0x2b2b33,
  device: 0x565c6b,
  screen: 0x8fe3ff,
  shadow: 0x000000,
  deskTop: 0xc99c6e,
  deskLeg: 0xa77c52,
  laptop: 0xa3abbd,
  laptopShade: 0x6c7488,
  mug: 0xe5534b,
  chair: 0x56627a,
  chairShade: 0x434d61,
} as const;

/** A character: their colours and haircut. They all share the same joints, so any animation plays on any of them. */
export type CrewLook = { hair: "bob" | "short" | "bun"; colours: CrewColours };

export type CrewLookName = "woman" | "man" | "coder";

export const CREW_LOOKS: Record<CrewLookName, CrewLook> = {
  /** Auburn bob, teal top, navy trousers, orange shoes. */
  woman: {
    hair: "bob",
    colours: {
      ...SHARED,
      skin: 0xe8a97f,
      skinShade: 0xcc8a60,
      blush: 0xf07a6a,
      hair: 0x9a3f22,
      hairLit: 0xb9562f,
      lips: 0x8f3a33,
      uniform: 0x2bb5c8,
      uniformShade: 0x1f95a8,
      collar: 0xe6f7fa,
      sleeve: 0x2bb5c8,
      sleeveBack: 0x1f8597,
      trousers: 0x3e4b7d,
      trousersBack: 0x2e3963,
      shoe: 0xf5a83a,
      shoeBack: 0xd68b22,
    },
  },
  /** Short dark hair, mustard jumper, green trousers, red shoes. */
  man: {
    hair: "short",
    colours: {
      ...SHARED,
      skin: 0xb9784f,
      skinShade: 0x9a603b,
      blush: 0xd9634f,
      hair: 0x2f2522,
      hairLit: 0x4a3a35,
      lips: 0x6e2e26,
      uniform: 0xf2b134,
      uniformShade: 0xd39420,
      collar: 0xffffff,
      sleeve: 0xf2b134,
      sleeveBack: 0xc78716,
      trousers: 0x3f8a68,
      trousersBack: 0x2f6c51,
      shoe: 0xe5534b,
      shoeBack: 0xc23e37,
    },
  },
  /** Dark hair up in a bun, green top, grey trousers, white shoes. */
  coder: {
    hair: "bun",
    colours: {
      ...SHARED,
      skin: 0xf0c3a0,
      skinShade: 0xd6a27c,
      blush: 0xf08a7a,
      hair: 0x3a2a26,
      hairLit: 0x584039,
      lips: 0x9b4a40,
      uniform: 0x6cc28a,
      uniformShade: 0x52a571,
      collar: 0xf1fbf4,
      sleeve: 0x6cc28a,
      sleeveBack: 0x4a9566,
      trousers: 0x6f7787,
      trousersBack: 0x5a6170,
      shoe: 0xf4f4f4,
      shoeBack: 0xd9d9d9,
    },
  },
};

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
