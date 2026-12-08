import type * as Pixi from "pixi.js";
import type { CrewLook, CrewPose } from "@/components/agent-robots/crew-rig";

/**
 * The jointed crew member as PixiJS containers (#dock-others), drawn flat and rounded: soft shapes, no outlines, a big
 * head on a small body, one darker shade where a part turns away, and a soft shadow on the floor. Each part is its own
 * Graphics, hung off its parent at a joint: hips → torso → neck → head; shoulder → upper arm → elbow → forearm → hand
 * (the front hand holds the device); hip → thigh → knee → shin → ankle → shoe. setPose turns the joints.
 *
 * `look` is the character: their colours and haircut. Pixi is passed in (the page loads it only in the browser).
 */
export type Crew = {
  root: Pixi.Container;
  /** Their desk with its laptop and mug, and their chair: drawn apart from them, so it stays where it is when they
   * walk off. Placed where they sit (at their hips' height, standing). */
  station: Pixi.Container;
  setPose: (pose: CrewPose) => void;
  /** Whether the device is in their hand. */
  setDevice: (visible: boolean) => void;
};

export type CrewProps = "device" | "desk";

/** How far below the hips the soles are. */
const FEET = 17.5;

export function buildCrew(P: typeof Pixi, look: CrewLook): Crew {
  const C = look.colours;
  const container = (x = 0, y = 0) => {
    const c = new P.Container();
    c.position.set(x, y);
    return c;
  };
  /** A limb segment hanging from its joint: a pill `length` long between its round ends. */
  const pill = (length: number, width: number, colour: number) =>
    new P.Graphics().roundRect(-width / 2, -width / 2, width, length + width, width / 2).fill(colour);

  // The figure stands on its hips; the root moves it about. The shadow stays on the floor while the body bobs.
  const root = container();
  const shadow = new P.Graphics().ellipse(0, FEET, 11, 2.6).fill({ color: C.shadow, alpha: 0.14 });
  const figure = container();
  root.addChild(shadow, figure);

  function leg(x: number, front: boolean) {
    const cloth = front ? C.trousers : C.trousersBack;
    const hip = container(x, 0);
    hip.addChild(pill(8, 5.5, cloth));
    const knee = container(0, 8);
    knee.addChild(pill(7, 5, cloth));
    hip.addChild(knee);
    // The shoe stays level whatever the leg does, and points forward.
    const ankle = container(0, 7);
    ankle.addChild(new P.Graphics().roundRect(-3, -1.5, 8.5, 4, 2).fill(front ? C.shoe : C.shoeBack));
    knee.addChild(ankle);
    return { hip, knee, ankle };
  }

  function arm(x: number, front: boolean) {
    const cloth = front ? C.sleeve : C.sleeveBack;
    const shoulder = container(x, -12.5);
    shoulder.addChild(pill(6, 4.6, cloth));
    const elbow = container(0, 6);
    elbow.addChild(pill(5.5, 4.2, cloth));
    shoulder.addChild(elbow);
    const hand = container(0, 6.5);
    // In the front hand, the device, held level across it.
    const device = container(0, 0.5);
    if (front) {
      device.addChild(new P.Graphics().roundRect(-1, -2.6, 9.5, 5.2, 1.6).fill(C.device).roundRect(0.6, -1.5, 6.3, 3, 1).fill(C.screen));
      hand.addChild(device);
    }
    hand.addChild(new P.Graphics().circle(0, 0, 2.4).fill(front ? C.skin : C.skinShade));
    elbow.addChild(hand);
    return { shoulder, elbow, device };
  }

  /** The torso, from the hips up: a soft rounded block, its right edge in shade, a pale V collar, the trousers' top. */
  function torso() {
    return new P.Graphics()
      .roundRect(-7.5, -15, 15, 16, 5.5).fill(C.uniformShade)
      .roundRect(-7.5, -15, 12.5, 16, 5.5).fill(C.uniform)
      .poly([-4.5, -15, 0, -10, 4.5, -15, 2.6, -15, 0, -12.2, -2.6, -15]).fill(C.collar)
      .roundRect(-7, -2.5, 14, 4, 2).fill(C.trousers);
  }

  /** The hair: a bob that hangs behind the face to the jaw with a fringe swept to one side, a short cut with a
   * side parting, sideburns and ears showing, or hair pulled up into a bun. The first part goes behind the face, the
   * second over it. */
  function hair(): [Pixi.Graphics, Pixi.Graphics] {
    if (look.hair === "bun") {
      return [
        new P.Graphics().roundRect(-10.5, -27.5, 21, 15, 8).fill(C.hair).circle(1, -30.5, 4.6).fill(C.hair).circle(-0.2, -31.6, 1.6).fill(C.hairLit),
        new P.Graphics()
          .roundRect(-10, -28.5, 20, 8.5, 4.2).fill(C.hair)
          .poly([-10, -21, -10, -24, 3, -24, 9.5, -21.5]).fill(C.hair)
          .roundRect(-4.5, -27.3, 6.5, 1.5, 0.75).fill(C.hairLit),
      ];
    }
    if (look.hair === "bob") {
      return [
        new P.Graphics().roundRect(-11.5, -27.5, 23, 24, 10).fill(C.hair),
        new P.Graphics()
          .roundRect(-10.5, -28.5, 21, 9, 4.5).fill(C.hair)
          .poly([-10.5, -20, -10.5, -24, 5, -24, -3, -18.5]).fill(C.hair)
          .roundRect(-4, -27.2, 7, 1.6, 0.8).fill(C.hairLit),
      ];
    }
    return [
      new P.Graphics().circle(-9.2, -14.5, 2.4).fill(C.skinShade).circle(9.2, -14.5, 2.4).fill(C.skinShade),
      new P.Graphics()
        .roundRect(-9.8, -28, 19.6, 9.5, 4.8).fill(C.hair)
        .poly([-9.8, -20, -9.8, -23, 9.8, -23, 9.8, -20.5, 0, -21.5]).fill(C.hair)
        .rect(-9.6, -21, 1.8, 5).fill(C.hair)
        .rect(7.8, -21, 1.8, 5).fill(C.hair)
        .rect(-3.2, -28, 1, 5).fill(C.hairLit)
        .roundRect(0, -27, 6, 1.4, 0.7).fill(C.hairLit),
    ];
  }

  /** The big round head on its neck: the hair, the face, big eyes looking ahead with a glint, brows, a small nose,
   * a smile and a blush. */
  function head() {
    const neck = container(0, -14);
    const smile = new P.Graphics().arc(1.6, -9.2, 2, 0.35, Math.PI - 0.35).stroke({ width: 1, color: C.lips, cap: "round" });
    const [behind, over] = hair();
    const brow = look.hair === "short" ? 1.6 : 1.2;
    neck.addChild(
      new P.Graphics().roundRect(-2, -3.5, 4, 4.5, 1.5).fill(C.skinShade),
      behind,
      new P.Graphics().roundRect(-9, -25, 18, 20, 8.5).fill(C.skin),
      over,
      new P.Graphics()
        .ellipse(-2.6, -14, 2.7, 3.2).fill(C.white)
        .ellipse(4.4, -14, 2.7, 3.2).fill(C.white)
        .circle(-1.8, -13.6, 1.55).fill(C.eye)
        .circle(5.2, -13.6, 1.55).fill(C.eye)
        .circle(-1.3, -14.3, 0.55).fill(C.white)
        .circle(5.7, -14.3, 0.55).fill(C.white)
        .roundRect(-5, -18.8, 4.2, brow, brow / 2).fill(C.hair)
        .roundRect(2.3, -18.8, 4.2, brow, brow / 2).fill(C.hair)
        .ellipse(1.6, -11, 1.3, 1).fill(C.skinShade)
        .circle(-5.8, -10.5, 1.5).fill({ color: C.blush, alpha: 0.35 })
        .circle(7.4, -10.5, 1.3).fill({ color: C.blush, alpha: 0.35 }),
      smile,
    );
    return neck;
  }

  // Back to front: the back arm, the back leg, the front leg, the body and head, then the front arm over it all. The
  // arms ride on copies of the torso's turn, so they follow it while drawn in their own layer.
  const backArmLayer = container();
  const backArm = arm(6, false);
  backArmLayer.addChild(backArm.shoulder);
  const backLeg = leg(2.8, false);
  const frontLeg = leg(-2.8, true);
  const bodyLayer = container();
  const neck = head();
  const frontArm = arm(-6, true);
  bodyLayer.addChild(torso(), neck, frontArm.shoulder);
  figure.addChild(backArmLayer, backLeg.hip, frontLeg.hip, bodyLayer);

  // The desk and chair stand on the floor, apart from the figure, so they stay put when the figure gets up: the
  // desk in front of the seat, the chair behind.
  const desk = new P.Graphics()
    // The desk: a top on two legs.
    .roundRect(3, 0, 23, 2.4, 1).fill(C.deskTop)
    .rect(5, 2, 2, FEET - 2).fill(C.deskLeg)
    .rect(22, 2, 2, FEET - 2).fill(C.deskLeg)
    // The laptop: its base on the desk, its lid tilted back towards them, the screen's light on its inner side.
    .roundRect(5, -1.3, 12, 1.5, 0.6).fill(C.laptop)
    .poly([16, -0.6, 17.6, -0.6, 20.8, -11.5, 19.2, -11.5]).fill(C.laptopShade)
    .poly([15.6, -1.6, 16.3, -1.6, 19.2, -11, 18.5, -11]).fill({ color: C.screen, alpha: 0.85 })
    // A mug.
    .roundRect(21.5, -3.6, 3, 3.6, 0.8).fill(C.mug);
  const chair = new P.Graphics()
    .roundRect(-11, -4, 2.6, 16, 1.3).fill(C.chairShade)
    .roundRect(-10, 9.6, 13, 2.4, 1.2).fill(C.chair)
    .rect(-4.5, 12, 2, FEET - 13.5).fill(C.chairShade)
    .roundRect(-9, FEET - 1.6, 11, 1.6, 0.8).fill(C.chairShade);
  const station = container();
  station.addChild(desk, chair);

  function setPose(pose: CrewPose) {
    figure.y = -pose.bob;
    backArmLayer.rotation = pose.torso;
    bodyLayer.rotation = pose.torso;
    neck.rotation = pose.head;
    frontArm.shoulder.rotation = pose.frontShoulder;
    frontArm.elbow.rotation = pose.frontElbow;
    frontArm.device.rotation = -(pose.torso + pose.frontShoulder + pose.frontElbow);
    backArm.shoulder.rotation = pose.backShoulder;
    backArm.elbow.rotation = pose.backElbow;
    for (const [part, hip, knee] of [[frontLeg, pose.frontHip, pose.frontKnee], [backLeg, pose.backHip, pose.backKnee]] as const) {
      part.hip.rotation = hip;
      part.knee.rotation = knee;
      part.ankle.rotation = -(hip + knee);
    }
  }

  const setDevice = (visible: boolean) => {
    frontArm.device.visible = visible;
  };

  return { root, station, setPose, setDevice };
}

/** Where a figure's hips go so its feet stand on `floor`. */
export const hipsAbove = (floor: number) => floor - FEET - 1;
