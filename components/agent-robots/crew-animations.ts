import type { CrewPose } from "@/components/agent-robots/crew-rig";
import type { CrewProps } from "@/components/agent-robots/pixi-crew";

/**
 * The crew's animations (#dock-others), and nothing else: each one says where every joint is at time `t` seconds. Any
 * character plays any of them, since they all share the same joints.
 */
export type CrewAnimation = {
  name: CrewAnimationName;
  /** The joints at `t` seconds. */
  pose: (t: number) => CrewPose;
  /** Whether the figure walks up and down its spot while it plays, or stays put. */
  moves: boolean;
  /** How long one full sequence lasts, in seconds: a switch to another animation waits for the sequence to end. Every
   * animation starts from the same stance (feet together, no lift), so one can follow another without a jump. */
  cycle: number;
  /** What they have with them while it plays. */
  props: CrewProps;
  /** How far to stand back from the middle of their spot (in drawing units), to make room for what they have. */
  offset: number;
  /** Which way one that moves goes, as the figure faces: forward when not said. */
  heading?: "forward" | "back" | "left" | "right";
  /** How fast one that moves goes, in walking paces: 1 when not said. */
  pace?: number;
};

export type CrewAnimationName =
  | "idle" | "walk" | "type" | "point" | "wave" | "pump" | "stomp"
  // Moving about.
  | "walkBack" | "strafeLeft" | "strafeRight" | "jog" | "jogBack" | "jogStrafeLeft" | "jogStrafeRight"
  | "run" | "runBack" | "runStrafeLeft" | "runStrafeRight" | "crouchWalk" | "crouchBack" | "crouchStrafeLeft" | "crouchStrafeRight"
  | "jump" | "walkJump" | "jogJump" | "runJump" | "fall"
  // Standing idle.
  | "idleShift" | "idleLook" | "idleStretch" | "idleWrist" | "idleScratch" | "idleHips" | "idleFolded" | "idleBend" | "idleShake"
  // Talking.
  | "talk" | "talkOpen" | "talkOneHand" | "talkGather" | "talkCount" | "talkLean"
  // Gestures.
  | "cheer" | "thumbsUp" | "shrug" | "bow" | "clap" | "nod" | "shakeHead" | "facepalm" | "salute" | "think" | "laugh" | "crouch" | "beckon" | "glanceBack"
  // Dances.
  | "spin" | "twist" | "sideStep" | "armWave" | "getLow" | "kneeHop" | "shuffle" | "disco" | "highKick";

/**
 * Standing still: holding the device out in front, breathing slowly (a little rise and fall), the free arm hanging
 * loose and swaying, the head now and then tilting.
 */
const idle: CrewAnimation = {
  name: "idle",
  moves: false,
  props: "device",
  offset: 0,
  // Two breaths and one look about.
  cycle: 6.4,
  pose(t) {
    const breath = Math.sin((t / 3.2) * Math.PI * 2);
    const look = Math.sin((t / 6.4) * Math.PI * 2);
    return {
      bob: 0.35 * (1 - Math.cos((t / 3.2) * Math.PI * 2)),
      torso: 0.015 * breath,
      head: 0.06 * Math.max(0, look) - 0.03 * Math.max(0, -look),
      frontShoulder: -0.25 + 0.03 * breath,
      frontElbow: -1.25,
      backShoulder: 0.08 + 0.04 * Math.sin((t / 3.2) * Math.PI * 2),
      backElbow: -0.15,
      frontHip: 0,
      frontKnee: 0,
      backHip: 0,
      backKnee: 0,
    };
  },
};

/**
 * Walking: legs swing opposite each other, knees bend on the back swing, the free arm swings against its leg, the
 * head nods a little and the body bobs at each footfall. One stride every 0.9 seconds.
 */
const walk: CrewAnimation = {
  name: "walk",
  moves: true,
  props: "device",
  offset: 0,
  // One stride: a step with each foot.
  cycle: 0.9,
  pose(t) {
    const phase = (t / 0.9) * Math.PI * 2;
    const s = Math.sin(phase);
    return {
      bob: Math.abs(s) * 1.2,
      torso: -0.05,
      head: 0.04 * Math.sin(phase * 2),
      frontShoulder: -0.2 + 0.12 * s,
      frontElbow: -1.2,
      backShoulder: 0.4 * s,
      backElbow: -0.3,
      frontHip: -0.45 * s,
      frontKnee: 0.7 * Math.max(0, s),
      backHip: 0.45 * s,
      backKnee: 0.7 * Math.max(0, -s),
    };
  },
};

/**
 * Sitting at a desk typing: on a chair (the body drops by the length of a thigh), thighs level, shins down, leaning
 * in a little, both hands on the laptop's keys tapping in turn, the head bent to the screen and now and then lifting.
 */
const type: CrewAnimation = {
  name: "type",
  moves: false,
  props: "desk",
  offset: -9,
  // Eight taps and a look up.
  cycle: 2,
  pose(t) {
    const tap = Math.sin((t / 0.25) * Math.PI * 2);
    const look = Math.max(0, Math.sin((t / 2) * Math.PI * 2 - 1.2));
    return {
      bob: -7.5,
      torso: 0.04,
      head: 0.12 - 0.1 * look,
      frontShoulder: -1.0,
      frontElbow: -0.5 + 0.09 * Math.max(0, tap),
      backShoulder: -0.55,
      backElbow: -1.0 + 0.09 * Math.max(0, -tap),
      frontHip: -1.5,
      frontKnee: 1.5,
      backHip: -1.45,
      backKnee: 1.45,
    };
  },
};

/** How a move eases into its next key: "inOut" starts and ends gently, "out" starts fast and lands gently (a snap
 * that settles), "linear" goes evenly. */
type Ease = "inOut" | "out" | "linear";
const EASES: Record<Ease, (x: number) => number> = {
  inOut: (x) => x * x * (3 - 2 * x),
  out: (x) => 1 - (1 - x) ** 3,
  linear: (x) => x,
};

/** A value over time from keys `[time, value, ease into it]`, in time order; it holds the first and last value outside them. */
function curve(keys: [number, number, Ease?][]): (t: number) => number {
  return (t) => {
    if (t <= keys[0]![0]) return keys[0]![1];
    for (let i = 1; i < keys.length; i++) {
      const [t1, v1, ease = "inOut"] = keys[i]!;
      if (t <= t1) {
        const [t0, v0] = keys[i - 1]!;
        return v0 + (v1 - v0) * EASES[ease]((t - t0) / (t1 - t0));
      }
    }
    return keys[keys.length - 1]![1];
  };
}

/*
 * Pointing, in four seconds. Its timing follows how a person really points (studied from a motion-captured gesture,
 * not copied from it): a moment's rest, a small wind-up (the arm swings back a little first), a fast raise with the
 * elbow bending on the way up and straightening as it lands, an overshoot that settles, a hold with a few small
 * beats of emphasis, then a slower lowering with the elbow folding, past rest and back. The body leans and the head
 * turns towards where it points a moment before the arm gets there, and the other shoulder (the device arm) drops a
 * little to balance it. The free (back) arm points; the front hand keeps the device.
 */
const pointArm = curve([
  [0, 0.08], [1.0, 0.08], [1.2, 0.28], [1.65, -1.78, "out"], [1.9, -1.55], [2.6, -1.5], [3.35, 0.14], [3.65, 0.08], [4, 0.08],
]);
const pointElbow = curve([
  [0, -0.15], [1.0, -0.15], [1.2, -0.35], [1.45, -0.8], [1.75, -0.2, "out"], [2.6, -0.2], [2.95, -0.95], [3.4, -0.15, "out"], [4, -0.15],
]);
const pointHead = curve([[0, 0], [1.05, 0], [1.5, -0.1], [2.6, -0.1], [3.0, 0.02], [3.4, 0], [4, 0]]);
const pointLean = curve([[0, 0], [1.1, 0], [1.55, 0.05], [2.6, 0.05], [3.3, 0], [4, 0]]);
const pointDevice = curve([[0, -0.25], [1.1, -0.25], [1.6, -0.13], [2.6, -0.13], [3.3, -0.25], [4, -0.25]]);
const pointLift = curve([[0, 0], [1.2, 0], [1.6, 0.4], [2.6, 0.4], [3.3, 0], [4, 0]]);

const point: CrewAnimation = {
  name: "point",
  moves: false,
  props: "device",
  offset: 0,
  cycle: 4,
  pose(t) {
    // Three small beats of emphasis while it holds the point, growing and fading.
    const hold = (t - 1.9) / 0.7;
    const beat = hold > 0 && hold < 1 ? 0.12 * Math.sin(hold * Math.PI) * Math.sin(hold * 3 * Math.PI * 2) : 0;
    return {
      bob: pointLift(t),
      torso: pointLean(t),
      head: pointHead(t),
      frontShoulder: pointDevice(t),
      frontElbow: -1.25,
      backShoulder: pointArm(t),
      backElbow: pointElbow(t) + beat,
      frontHip: 0,
      frontKnee: 0,
      backHip: 0,
      backKnee: 0,
    };
  },
};

/*
 * Waving, in 2.4 seconds: the free arm swings up overhead with a snap, the forearm waves three times from the elbow
 * (biggest in the middle), and the arm comes back down; the head tips up a little and the body lifts with it.
 */
const waveArm = curve([[0, 0.08], [0.35, -2.7, "out"], [1.85, -2.65], [2.25, 0.08], [2.4, 0.08]]);
const waveElbow = curve([[0, -0.15], [0.35, -0.5], [1.85, -0.5], [2.25, -0.15], [2.4, -0.15]]);
const waveHead = curve([[0, 0], [0.4, -0.08], [1.85, -0.08], [2.3, 0], [2.4, 0]]);
const waveLift = curve([[0, 0], [0.35, 0.4], [1.85, 0.4], [2.3, 0], [2.4, 0]]);

const wave: CrewAnimation = {
  name: "wave",
  moves: false,
  props: "device",
  offset: 0,
  cycle: 2.4,
  pose(t) {
    const waving = (t - 0.35) / 1.5;
    const swing = waving > 0 && waving < 1 ? 0.45 * Math.sin(waving * Math.PI) * Math.sin(waving * 3 * Math.PI * 2) : 0;
    return {
      bob: waveLift(t),
      torso: 0,
      head: waveHead(t),
      frontShoulder: -0.25,
      frontElbow: -1.25,
      backShoulder: waveArm(t),
      backElbow: waveElbow(t) + swing,
      frontHip: 0,
      frontKnee: 0,
      backHip: 0,
      backKnee: 0,
    };
  },
};

/** How far into a move it is, from 0 to 1 and back: up gently by `inEnd` seconds, full until `outStart`, down to 0
 * at `end`. A dance starts and ends in the shared stance by riding on this. */
function envelope(t: number, inEnd: number, outStart: number, end: number): number {
  const up = Math.min(1, Math.max(0, t / inEnd));
  const down = Math.min(1, Math.max(0, (end - t) / (end - outStart)));
  return EASES.inOut(Math.min(up, down));
}

const TAU = Math.PI * 2;

/*
 * The two dances, five seconds each (#dock-others). Their structure follows two motion-captured dances (studied, not
 * copied): a beat of about 0.45 seconds, a step (one knee, then the other) every two beats, easing in from standing
 * and back out.
 *
 * Pump: upright and bouncy. The free arm pumps overhead on every beat, the device arm held out, the knees lifting in
 * turn with the hips swaying, the head nodding to the beat.
 */
const pump: CrewAnimation = {
  name: "pump",
  moves: false,
  props: "device",
  offset: 0,
  cycle: 5,
  pose(t) {
    const e = envelope(t, 0.5, 4.3, 5);
    const beat = Math.sin((t / 0.45) * TAU);
    const step = Math.sin((t / 0.9) * TAU);
    return {
      bob: e * 0.9 * Math.abs(step),
      torso: e * 0.06 * step,
      head: e * 0.09 * beat,
      frontShoulder: -0.25 + e * (-0.45 + 0.15 * beat),
      frontElbow: -1.25,
      backShoulder: 0.08 + e * (-2.65 + 0.35 * beat),
      backElbow: -0.15 + e * (-0.55 + 0.45 * Math.sin((t / 0.45) * TAU + 1)),
      frontHip: e * -0.4 * Math.max(0, step),
      frontKnee: e * 0.8 * Math.max(0, step),
      backHip: e * -0.4 * Math.max(0, -step),
      backKnee: e * 0.8 * Math.max(0, -step),
    };
  },
};

/*
 * Stomp: leaning forward in a low crouch, knees driving high in turn, both elbows pumping fast against each other
 * (the device hand too), the head bowed and nodding to the beat.
 */
const stomp: CrewAnimation = {
  name: "stomp",
  moves: false,
  props: "device",
  offset: 0,
  cycle: 5,
  pose(t) {
    const e = envelope(t, 0.6, 4.2, 5);
    const beat = Math.sin((t / 0.45) * TAU);
    const step = Math.sin((t / 0.9) * TAU);
    return {
      bob: e * (-1.6 + 0.8 * Math.abs(step)),
      torso: e * 0.22,
      head: e * (0.12 + 0.08 * beat),
      frontShoulder: -0.25 + e * (-0.1 - 0.45 * beat),
      frontElbow: -1.25,
      backShoulder: 0.08 + e * (-0.45 + 0.45 * beat),
      backElbow: -0.15 + e * (-1.3 + 0.25 * beat),
      frontHip: e * (-0.2 - 1.2 * Math.max(0, step)),
      frontKnee: e * (0.35 + 1.4 * Math.max(0, step)),
      backHip: e * (-0.2 - 1.2 * Math.max(0, -step)),
      backKnee: e * (0.35 + 1.4 * Math.max(0, -step)),
    };
  },
};

/*
 * The wider set (#1723): moving about, standing idle, talking, gestures and more dances. They were written by hand
 * after watching what a library of motion-captured moves does (how long each lasts, how many beats it has, how high
 * the hands and feet go, how far the body leans and turns); none of that library's motion is in here. Each is a few
 * keys and waves over the joints every humanoid has, so the flat crew and the 3D office's people play the same ones.
 */

/** The stance every one starts from and ends in: standing, the front hand holding the device out, the other loose. */
const REST: CrewPose = {
  bob: 0, torso: 0, head: 0,
  frontShoulder: -0.25, frontElbow: -1.25, backShoulder: 0.08, backElbow: -0.15,
  frontHip: 0, frontKnee: 0, backHip: 0, backKnee: 0,
};
/** The side-to-side joints at rest: what a pose that leaves one out means. */
const REST_3D = { sway: 0, turn: 0, headTurn: 0, frontArmOut: 0, backArmOut: 0, frontLegOut: 0, backLegOut: 0 } as const;

/** The stance moved `k` of the way (0 to 1) towards `to`: only the joints `to` names move. */
function towards(to: Partial<CrewPose>, k: number, base: CrewPose = REST): CrewPose {
  const out: CrewPose = { ...base };
  for (const key of Object.keys(to) as (keyof CrewPose)[]) {
    const from = base[key] ?? REST_3D[key as keyof typeof REST_3D] ?? 0;
    out[key] = from + ((to[key] ?? 0) - from) * k;
  }
  return out;
}

type Maker = Omit<CrewAnimation, "name" | "props" | "offset" | "moves"> & Partial<Pick<CrewAnimation, "moves">>;
const made = (name: CrewAnimationName, a: Maker): CrewAnimation => ({ name, props: "device", offset: 0, moves: false, ...a });

/** A wave from -1 to 1, `per` seconds a turn. */
const wave1 = (t: number, per: number, shift = 0) => Math.sin((t / per) * TAU + shift);
/** Only the top half of a wave: a lift that comes and goes. */
const lift = (x: number) => Math.max(0, x);

/*
 * Moving about. One gait serves them all: the legs swing against each other and the knee folds as its foot leaves
 * the ground, the free arm swings against its leg, the body bobs at each footfall. A jog is a quicker, bouncier walk
 * with the elbows bent; a run leans in and reaches further; a crouch drops the hips and bends the back. Backwards
 * plays the stride the other way round; sideways opens and closes the legs instead of swinging them.
 */
type Gait = {
  /** Seconds for a step with each foot. */
  stride: number;
  swing: number;
  knee: number;
  bounce: number;
  lean: number;
  arm: number;
  elbow: number;
  /** How far the hips drop, and how bent the legs stay. */
  drop?: number;
  bend?: number;
  heading?: CrewAnimation["heading"];
  pace: number;
};
function gait(name: CrewAnimationName, g: Gait): CrewAnimation {
  const { drop = 0, bend = 0, heading = "forward" } = g;
  const back = heading === "back";
  const side = heading === "left" ? 1 : heading === "right" ? -1 : 0;
  return made(name, {
    moves: true,
    cycle: g.stride,
    heading,
    pace: g.pace,
    pose(t) {
      const s = Math.sin((t / g.stride) * TAU * (back ? -1 : 1));
      // Sideways: the leading leg steps out, the other closes up; the legs barely swing.
      const swing = side ? g.swing * 0.2 : g.swing;
      const open = side * 0.32 * (g.swing / 0.45);
      return {
        bob: -drop + Math.abs(s) * g.bounce,
        torso: g.lean * (back ? -0.5 : 1) + (drop ? 0.35 : 0),
        head: (drop ? -0.25 : 0) + 0.04 * Math.sin((t / g.stride) * TAU * 2),
        frontShoulder: -0.2 + 0.3 * g.arm * s - (drop ? 0.3 : 0),
        frontElbow: -1.2,
        backShoulder: g.arm * s - (drop ? 0.3 : 0),
        backElbow: -g.elbow,
        // Walking backwards, the knee folds as the leg reaches back, not as it comes forward.
        frontHip: -bend - swing * s,
        frontKnee: bend * 1.8 + g.knee * lift(back ? -s : s),
        backHip: -bend + swing * s,
        backKnee: bend * 1.8 + g.knee * lift(back ? s : -s),
        sway: side ? 0.04 * s : 0.02 * s,
        turn: side ? 0 : 0.12 * (g.swing / 0.45) * s,
        frontLegOut: side ? open * lift(s) : 0,
        backLegOut: side ? -open * lift(-s) : 0,
        frontArmOut: side ? 0.1 : 0,
        backArmOut: side ? 0.12 + 0.08 * s : 0,
      };
    },
  });
}
const WALK: Gait = { stride: 0.95, swing: 0.42, knee: 0.7, bounce: 1.1, lean: -0.03, arm: 0.4, elbow: 0.3, pace: 1 };
const JOG: Gait = { stride: 0.68, swing: 0.6, knee: 1.15, bounce: 2.2, lean: 0.12, arm: 0.6, elbow: 1.3, pace: 2 };
const RUN: Gait = { stride: 0.56, swing: 0.85, knee: 1.5, bounce: 2.6, lean: 0.3, arm: 0.95, elbow: 1.5, pace: 3.2 };
const CROUCH: Gait = { stride: 1.6, swing: 0.3, knee: 0.55, bounce: 0.8, lean: 0.3, arm: 0.15, elbow: 1.1, drop: 3.2, bend: 0.55, pace: 0.6 };

/*
 * A jump: sink and swing the arms back, spring up with the arms thrown forward and the knees tucked, come down, sink
 * again to take the landing, and stand. `height` is how high the hips go; a running jump is higher, and leans in.
 */
function jump(name: CrewAnimationName, cycle: number, height: number, lean: number, pace: number): CrewAnimation {
  const k = cycle / 1.9;
  const up = curve([[0, 0], [0.45 * k, -2.6], [0.7 * k, height * 0.7, "out"], [0.95 * k, height], [1.25 * k, 0.3], [1.45 * k, -2.2, "out"], [1.8 * k, 0], [cycle, 0]]);
  const fold = curve([[0, 0], [0.45 * k, 0.75], [0.7 * k, 0.1, "out"], [0.95 * k, 0.9], [1.25 * k, 0.2], [1.45 * k, 0.65, "out"], [1.8 * k, 0], [cycle, 0]]);
  const arms = curve([[0, 0], [0.45 * k, 0.7], [0.75 * k, -1.9, "out"], [1.2 * k, -0.9], [1.5 * k, 0.2], [1.8 * k, 0], [cycle, 0]]);
  return made(name, {
    moves: pace > 0,
    cycle,
    pace,
    pose(t) {
      const f = fold(t);
      const a = arms(t);
      return {
        bob: up(t),
        torso: lean + 0.35 * f,
        head: -0.1 * f,
        frontShoulder: REST.frontShoulder + a * 0.6,
        frontElbow: -1.25,
        backShoulder: REST.backShoulder + a,
        backElbow: -0.15 - 0.5 * Math.abs(a),
        frontHip: -1.1 * f,
        frontKnee: 1.9 * f,
        backHip: -0.9 * f,
        backKnee: 1.8 * f,
        backArmOut: 0.25 * Math.abs(a),
      };
    },
  });
}

/** Falling: arms flung out and up, flailing a little, the legs apart and treading the air, until something stops it. */
const fall = made("fall", {
  cycle: 3.2,
  pose(t) {
    const flail = wave1(t, 0.8);
    return {
      ...REST,
      torso: 0.08 + 0.05 * wave1(t, 1.6),
      head: -0.15,
      frontShoulder: -0.9 + 0.2 * flail,
      frontElbow: -0.7,
      backShoulder: -1.0 - 0.25 * flail,
      backElbow: -0.6 + 0.2 * wave1(t, 0.8, 1),
      frontHip: -0.35 + 0.25 * wave1(t, 1.07),
      frontKnee: 0.6 + 0.2 * wave1(t, 1.07),
      backHip: 0.2 - 0.25 * wave1(t, 1.07),
      backKnee: 0.5 - 0.2 * wave1(t, 1.07),
      frontArmOut: 1.1 + 0.15 * flail,
      backArmOut: 1.15 - 0.15 * flail,
      frontLegOut: 0.25,
      backLegOut: 0.25,
    };
  },
});

/*
 * Standing idle. Each is the breathing stance with one small thing a waiting person does, done once: it eases in
 * from rest, holds, and eases back, so any can follow any.
 */
function idling(name: CrewAnimationName, cycle: number, inEnd: number, outStart: number, to: (t: number, e: number) => Partial<CrewPose>, extra?: (t: number, e: number) => Partial<CrewPose>): CrewAnimation {
  return made(name, {
    cycle,
    pose(t) {
      const e = envelope(t, inEnd, outStart, cycle);
      const breath = wave1(t, 3.2);
      const base = towards(to(t, e), e);
      base.torso += 0.012 * breath;
      base.bob += 0.2 * (1 - Math.cos((t / 3.2) * TAU)) * (1 - e);
      return extra ? { ...base, ...extra(t, e) } : base;
    },
  });
}

/** Shifting the weight onto one leg: the hips slide over, the other knee softens, the shoulders tip the other way. */
const idleShift = idling("idleShift", 5.6, 1.2, 4.2, () => ({ sway: 0.07, bob: -0.4, frontKnee: 0.28, frontHip: -0.16, torso: -0.02, head: 0.03, backShoulder: 0.14 }));
/** Looking about: the head turns one way, then further the other, the shoulders following a little. */
const idleLook = idling("idleLook", 6.2, 0.8, 5.4, (t) => {
  const look = Math.sin((t / 6.2) * TAU);
  return { headTurn: 0.75 * look, turn: 0.18 * look, head: -0.04 * Math.abs(look) };
});
/** A stretch: both arms up overhead and apart, back arched, up on the toes, then a slow let-down. */
const idleStretch = idling("idleStretch", 6.6, 1.6, 4.6, () => ({
  frontShoulder: -2.85, frontElbow: -0.25, backShoulder: -2.95, backElbow: -0.3, frontArmOut: 0.35, backArmOut: 0.35, torso: -0.14, head: -0.2, bob: 0.7,
}));
/** A look at the wrist: the free forearm comes up across the chest and the head drops to it. */
const idleWrist = idling("idleWrist", 4.4, 0.9, 3.4, () => ({ backShoulder: -0.75, backElbow: -1.75, backArmOut: -0.25, head: 0.24, headTurn: -0.2 }));
/** A scratch of the head: the free hand goes up behind it and rubs. */
const idleScratch = idling("idleScratch", 6, 1, 4.8, (t) => ({ backShoulder: -2.2, backElbow: -2.15 + 0.14 * wave1(t, 0.35), backArmOut: 0.45, head: 0.1, sway: -0.03 }));
/** Hands on hips: elbows out, chest up, rocking slowly on the heels. */
const idleHips = idling("idleHips", 5.8, 1, 4.6, (t) => ({
  frontShoulder: 0.3, frontElbow: -1.2, backShoulder: 0.35, backElbow: -1.3, frontArmOut: 0.55, backArmOut: 0.55, torso: -0.05 + 0.02 * wave1(t, 2.2), head: -0.05,
}));
/** Arms folded across the chest, the weight a little back. */
const idleFolded = idling("idleFolded", 6.4, 1.1, 5.1, () => ({
  frontShoulder: -0.55, frontElbow: -1.85, backShoulder: -0.5, backElbow: -1.95, frontArmOut: -0.3, backArmOut: -0.3, torso: -0.04, sway: 0.03,
}));
/** Bending right down to see to a shoe: the knees give, the back folds over, the free hand reaches for the foot. */
const idleBend = idling("idleBend", 5.8, 1.4, 4.2, () => ({
  torso: 1.15, head: 0.25, bob: -3.4, frontHip: -0.75, frontKnee: 1.25, backHip: -0.6, backKnee: 1.1, backShoulder: -1.15, backElbow: -0.25, frontShoulder: -0.9,
}));
/** Shaking a leg out: the weight goes onto one foot and the other lifts and shakes loose. */
const idleShake = idling("idleShake", 6.2, 1.2, 4.6, (t) => ({
  sway: -0.06, backHip: -0.55 + 0.12 * wave1(t, 0.4), backKnee: 0.95 + 0.3 * wave1(t, 0.4, 1), backArmOut: 0.2, torso: -0.03,
}));

/*
 * Talking. The hands come up in front of the chest and beat to the words (two waves of different lengths, so it never
 * quite repeats), the head nodding along and the weight shifting. How wide, and with which hand, tells them apart.
 */
function talking(name: CrewAnimationName, cycle: number, o: { wide?: number; oneHand?: boolean; lean?: number; meet?: boolean; chop?: boolean }): CrewAnimation {
  const { wide = 0.1, oneHand = false, lean = 0, meet = false, chop = false } = o;
  return made(name, {
    cycle,
    pose(t) {
      const e = envelope(t, 0.6, cycle - 0.7, cycle);
      const beat = 0.6 * wave1(t, 0.9) + 0.4 * wave1(t, 1.45, 1);
      const off = 0.6 * wave1(t, 1.1, 2) + 0.4 * wave1(t, 0.7);
      // A chop: the hand drops sharply on each count and lifts again.
      const count = chop ? -0.45 * lift(wave1(t, 0.75)) ** 3 : 0;
      // Hands that meet: they come together, hold, and open again, twice.
      const gather = meet ? 0.5 + 0.5 * wave1(t, cycle / 2, -1.2) : 0;
      return towards(
        {
          backShoulder: -0.75 + 0.18 * beat - count,
          backElbow: -1.45 + 0.3 * off + count,
          backArmOut: wide * (1 + 0.6 * beat) - 0.32 * gather,
          frontShoulder: oneHand ? REST.frontShoulder : -0.7 + 0.15 * off,
          frontElbow: oneHand ? REST.frontElbow : -1.4 + 0.25 * beat,
          frontArmOut: oneHand ? 0 : wide * (1 + 0.6 * off) - 0.32 * gather,
          head: 0.05 * beat + (lean ? 0.06 : 0),
          headTurn: 0.12 * wave1(t, cycle / 2),
          torso: lean + 0.02 * off,
          sway: 0.025 * wave1(t, cycle / 2, 0.5),
        },
        e,
      );
    },
  });
}

/*
 * Gestures: one clear thing said with the body, in a few seconds. As in pointing above, each has a small wind-up,
 * a quick move that lands and settles, a hold, and a slower way back.
 */
function gesture(name: CrewAnimationName, cycle: number, inEnd: number, outStart: number, to: (t: number, e: number) => Partial<CrewPose>): CrewAnimation {
  return made(name, { cycle, pose: (t) => towards(to(t, envelope(t, inEnd, outStart, cycle)), envelope(t, inEnd, outStart, cycle)) });
}
/** Beats of something done `times` over while a gesture holds, from `from` to `to` seconds: biggest in the middle. */
function beats(t: number, from: number, to: number, times: number): number {
  const at = (t - from) / (to - from);
  return at > 0 && at < 1 ? Math.sin(at * Math.PI) * Math.sin(at * times * TAU) : 0;
}

/** A cheer: the free fist punches up twice, with a hop under each. */
const cheer = gesture("cheer", 3.2, 0.3, 2.6, (t) => {
  const punch = lift(wave1(t - 0.3, 1.1));
  return { backShoulder: -2.3 - 0.65 * punch, backElbow: -1.3 + 1.1 * punch, backArmOut: 0.15, bob: 1.8 * punch, head: -0.12, torso: -0.05, frontKnee: 0.25 * (1 - punch), backKnee: 0.25 * (1 - punch) };
});
/** A thumbs-up: the free hand comes up in front, a small push forward, a nod with it. */
const thumbsUp = gesture("thumbsUp", 3.4, 0.45, 2.6, (t) => ({ backShoulder: -1.15 - 0.12 * beats(t, 0.6, 1.6, 1), backElbow: -0.95, backArmOut: 0.12, head: 0.1 * lift(beats(t, 0.7, 2.2, 2)) }));
/** A shrug: both forearms turn out and up, the shoulders lift, the head tips to one side. */
const shrug = gesture("shrug", 3.2, 0.5, 2.2, () => ({
  frontShoulder: -0.2, frontElbow: -1.5, backShoulder: -0.2, backElbow: -1.5, frontArmOut: 0.5, backArmOut: 0.5, bob: 0.4, head: -0.06, sway: 0.03, headTurn: 0.15,
}));
/** A bow: from the hips, the head following, arms hanging, held, and up again. */
const bow = gesture("bow", 4.6, 1.1, 3.2, () => ({ torso: 0.85, head: 0.3, bob: -0.6, backShoulder: -0.7, frontShoulder: -0.8, frontKnee: 0.12, backKnee: 0.12 }));
/** Clapping: both hands up in front, coming together fast eight times, the body bouncing with it. */
const clap = gesture("clap", 3.6, 0.4, 3.0, (t) => {
  const together = Math.abs(wave1(t, 0.56));
  return {
    frontShoulder: -0.95, frontElbow: -1.35, backShoulder: -0.95, backElbow: -1.35, frontArmOut: 0.22 - 0.5 * together, backArmOut: 0.22 - 0.5 * together, bob: 0.4 * together, head: -0.05,
  };
});
/** A nod: yes, three times, each smaller than the last. */
const nod = gesture("nod", 2.6, 0.2, 2.2, (t) => ({ head: 0.22 * lift(beats(t, 0.2, 2.2, 3)) + 0.04, torso: 0.02 }));
/** A shake of the head: no, side to side three times; side on, it reads as the head rocking. */
const shakeHead = gesture("shakeHead", 3.2, 0.3, 2.8, (t) => ({ headTurn: 0.55 * beats(t, 0.3, 2.8, 3), head: 0.05 + 0.03 * beats(t, 0.3, 2.8, 3) }));
/** A hand to the face: the free palm comes up over the eyes, the head sinks into it, a slow shake. */
const facepalm = gesture("facepalm", 4.6, 0.8, 3.6, (t) => ({ backShoulder: -1.75, backElbow: -2.35, backArmOut: -0.12, head: 0.3, torso: 0.1, headTurn: 0.12 * beats(t, 1.2, 3.4, 2) }));
/** A salute: the free hand snaps up to the brow, holds, and snaps down. */
const salute = made("salute", {
  cycle: 3.6,
  pose(t) {
    const up = curve([[0, 0], [0.3, 0], [0.55, 1.08, "out"], [0.75, 1], [2.5, 1], [2.75, 0, "out"], [3.6, 0]])(t);
    return towards({ backShoulder: -1.5, backElbow: -2.25, backArmOut: 0.85, torso: -0.04, head: -0.05, frontShoulder: -0.1 }, up);
  },
});
/** Thinking: the free hand to the chin, the weight on one leg, the head tipped, the eyes going up and away. */
const think = gesture("think", 5.6, 0.9, 4.5, (t) => ({ backShoulder: -0.95, backElbow: -2.3, backArmOut: -0.1, head: -0.08, headTurn: 0.3 * wave1(t, 5.6), sway: 0.05, frontKnee: 0.18 }));
/** A laugh: the head goes back, then the body folds forward shaking, a hand to the belly. */
const laugh = made("laugh", {
  cycle: 4.2,
  pose(t) {
    const e = envelope(t, 0.4, 3.4, 4.2);
    const fold = curve([[0, -0.12], [0.6, -0.16], [1.5, 0.42], [2.9, 0.3], [4.2, 0]])(t);
    const shake = 0.05 * wave1(t, 0.22);
    return towards({ torso: fold + shake, head: -0.3 * (fold < 0 ? 1 : 0) + 0.15 * lift(fold) + shake, bob: -1.2 * lift(fold) + 6 * shake, backShoulder: -0.6, backElbow: -1.7, backArmOut: -0.25, frontKnee: 0.3 * lift(fold), backKnee: 0.3 * lift(fold) }, e);
  },
});
/** Ducking down: a quick drop onto the heels, arms out in front for balance, a look about, and up again. */
const crouch = gesture("crouch", 4.2, 0.6, 3.2, (t) => ({
  bob: -6, frontHip: -1.25, frontKnee: 2.2, backHip: -1.15, backKnee: 2.1, torso: 0.4, head: -0.3, backShoulder: -0.9, backElbow: -0.9, frontShoulder: -0.7, headTurn: 0.4 * beats(t, 1, 3, 1),
}));
/** Come here: the free arm reaches out, palm up, and the forearm curls in three times. */
const beckon = gesture("beckon", 3.4, 0.45, 2.7, (t) => ({ backShoulder: -1.2, backElbow: -0.7 - 0.75 * lift(beats(t, 0.5, 2.6, 3)), backArmOut: 0.1, head: -0.06, torso: 0.03 }));
/** A look back over the shoulder: the shoulders turn, the head further, a hold, and back. */
const glanceBack = gesture("glanceBack", 3.8, 0.7, 2.8, () => ({ turn: 0.7, headTurn: 0.75, head: -0.05, sway: 0.03, backShoulder: 0.25, frontKnee: 0.12 }));

/*
 * More dances, five seconds each, on the same beat as pump and stomp (0.45 seconds, a step every two beats), easing
 * in from standing and back out.
 */
const BEAT = 0.45;
function dance(name: CrewAnimationName, to: (t: number, beat: number, step: number, e: number) => Partial<CrewPose>): CrewAnimation {
  return made(name, {
    cycle: 5,
    pose(t) {
      const e = envelope(t, 0.5, 4.3, 5);
      return towards(to(t, wave1(t, BEAT), wave1(t, BEAT * 2), e), e);
    },
  });
}
/** Spin: arms flung out, one full turn on the spot over four beats, twice, landing with a bounce. */
const spinRound = curve([[0, 0], [0.6, 0], [1.9, TAU, "inOut"], [2.6, TAU], [3.9, 2 * TAU, "inOut"], [5, 2 * TAU]]);
const spinArms = dance("spin", (_t, beat, step) => ({
  frontArmOut: 1.15, backArmOut: 1.25, backShoulder: -0.3, backElbow: -0.3, frontShoulder: -0.4, frontElbow: -0.6, bob: 0.9 * Math.abs(beat), frontKnee: 0.3 * lift(step), backKnee: 0.3 * lift(-step), head: -0.06,
}));
// The turn is kept within one round, so it ends facing front and the next move has nothing to unwind.
const spin: CrewAnimation = { ...spinArms, pose: (t) => ({ ...spinArms.pose(t), turn: spinRound(t) % TAU }) };
/** Twist: knees bent, the hips swivelling one way and the shoulders the other, elbows tucked and pumping, sinking and rising. */
const twist = dance("twist", (t, beat, step) => ({
  turn: 0.45 * beat, sway: 0.05 * step, bob: -1.8 + 0.9 * wave1(t, BEAT * 4), torso: 0.1,
  frontHip: -0.35, frontKnee: 0.75 + 0.15 * beat, backHip: -0.3, backKnee: 0.7 - 0.15 * beat,
  frontShoulder: -0.3 - 0.35 * beat, frontElbow: -1.5, backShoulder: -0.3 + 0.35 * beat, backElbow: -1.5, frontArmOut: 0.2, backArmOut: 0.2, headTurn: -0.3 * beat,
}));
/** Side step: a step out and a close to each side in turn, the body tipping into it, a clap of the hands as the feet meet. */
const sideStep = dance("sideStep", (t, beat, step) => {
  const closed = 1 - Math.abs(step);
  return {
    sway: 0.1 * step, bob: 0.8 * Math.abs(beat), frontLegOut: 0.3 * lift(step), backLegOut: 0.3 * lift(-step), frontKnee: 0.3 * lift(-step), backKnee: 0.3 * lift(step),
    frontShoulder: -0.9, frontElbow: -1.3, backShoulder: -0.9, backElbow: -1.3, frontArmOut: 0.35 - 0.6 * closed, backArmOut: 0.35 - 0.6 * closed, head: 0.06 * beat,
  };
});
/** Arm wave: arms out wide, a ripple running from one hand through the shoulders to the other and back. */
const armWave = dance("armWave", (t, _beat, step) => {
  const ripple = wave1(t, BEAT * 4);
  const late = wave1(t, BEAT * 4, -1.2);
  return {
    frontArmOut: 1.25 + 0.3 * ripple, frontShoulder: -0.2, frontElbow: -0.5 * lift(late) - 0.1, backArmOut: 1.25 - 0.3 * ripple, backShoulder: -0.2, backElbow: -0.5 * lift(-late) - 0.1,
    sway: 0.09 * ripple, head: 0.04 * ripple, headTurn: 0.3 * ripple, bob: 0.5 * Math.abs(step), frontKnee: 0.2 * lift(ripple), backKnee: 0.2 * lift(-ripple),
  };
});
/** Get low: a deep squat bouncing on the beat, both arms punching forward in turn. */
const getLow = dance("getLow", (_t, beat) => ({
  bob: -5 + 1.1 * Math.abs(beat), frontHip: -1.1, frontKnee: 1.9, backHip: -1.0, backKnee: 1.8, torso: 0.3, head: -0.2 + 0.06 * beat,
  frontShoulder: -1.0 - 0.4 * lift(beat), frontElbow: -1.2 + 0.8 * lift(beat), backShoulder: -1.0 - 0.4 * lift(-beat), backElbow: -1.2 + 0.8 * lift(-beat), frontLegOut: 0.2, backLegOut: 0.2,
}));
/** Knee hop: hopping on one leg with the other knee driven up high on every beat, the arms swinging against it. */
const kneeHop = dance("kneeHop", (_t, beat) => {
  const up = lift(beat);
  return {
    bob: 1.6 * Math.abs(beat), backHip: -1.45 * up, backKnee: 1.7 * up, frontKnee: 0.25 * (1 - up), torso: -0.04,
    frontShoulder: -0.25 - 0.5 * up, backShoulder: 0.5 * up - 0.2, backElbow: -1.2, head: 0.05 * beat,
  };
});
/** Shuffle: quick small steps twice to the beat, the hands held close in front rolling round each other. */
const shuffle = dance("shuffle", (t, _beat, step) => {
  const quick = wave1(t, BEAT);
  const roll = wave1(t, BEAT / 1.0, 1.57);
  return {
    bob: 0.7 * Math.abs(quick), frontHip: -0.3 * quick, frontKnee: 0.55 * lift(quick), backHip: 0.3 * quick, backKnee: 0.55 * lift(-quick), torso: 0.12, sway: 0.04 * step,
    frontShoulder: -0.85 + 0.15 * quick, frontElbow: -1.55 + 0.2 * roll, backShoulder: -0.85 - 0.15 * quick, backElbow: -1.55 - 0.2 * roll, frontArmOut: -0.12, backArmOut: -0.12, head: 0.08 + 0.05 * quick,
  };
});
/** Disco: the free arm points up and away, then down across the body, on alternate steps, the hips going with it. */
const disco = dance("disco", (_t, beat, step) => {
  const high = 0.5 + 0.5 * step;
  return {
    backShoulder: -2.5 * high - 0.5 * (1 - high), backElbow: -0.15, backArmOut: 0.75 * high - 0.55 * (1 - high), sway: 0.1 * step, turn: 0.2 * step, headTurn: -0.35 * step,
    head: -0.1 * high + 0.1 * (1 - high), bob: 0.8 * Math.abs(beat), frontKnee: 0.3 * lift(-step), backKnee: 0.3 * lift(step), frontArmOut: 0.3,
  };
});
/** High kick: a step, then the front leg kicks up straight ahead with the body leaning away, every four beats. */
const highKick = dance("highKick", (t, beat) => {
  const kick = lift(wave1(t, BEAT * 4)) ** 2;
  return {
    frontHip: -1.75 * kick, frontKnee: 0.1 * kick, backKnee: 0.2 * kick + 0.2 * lift(-beat) * (1 - kick), torso: -0.3 * kick, head: -0.1 * kick, bob: 0.8 * Math.abs(beat) * (1 - kick),
    backShoulder: 0.5 * kick - 0.2, backArmOut: 0.5 * kick + 0.15, frontArmOut: 0.5 * kick, frontShoulder: -0.25 - 0.3 * kick,
  };
});

const MOVES: CrewAnimation[] = [
  gait("walkBack", { ...WALK, stride: 1.3, heading: "back", pace: 0.7 }),
  gait("strafeLeft", { ...WALK, heading: "left", pace: 0.8 }),
  gait("strafeRight", { ...WALK, heading: "right", pace: 0.8 }),
  gait("jog", JOG),
  gait("jogBack", { ...JOG, heading: "back", pace: 1.5 }),
  gait("jogStrafeLeft", { ...JOG, heading: "left", pace: 1.7 }),
  gait("jogStrafeRight", { ...JOG, heading: "right", pace: 1.7 }),
  gait("run", RUN),
  gait("runBack", { ...RUN, stride: 0.52, swing: 0.6, heading: "back", pace: 2.2 }),
  gait("runStrafeLeft", { ...RUN, heading: "left", pace: 2.6 }),
  gait("runStrafeRight", { ...RUN, heading: "right", pace: 2.6 }),
  gait("crouchWalk", CROUCH),
  gait("crouchBack", { ...CROUCH, stride: 1.8, heading: "back", pace: 0.5 }),
  gait("crouchStrafeLeft", { ...CROUCH, heading: "left", pace: 0.55 }),
  gait("crouchStrafeRight", { ...CROUCH, heading: "right", pace: 0.55 }),
  jump("jump", 1.9, 5.5, 0, 0),
  jump("walkJump", 1.9, 6, 0.04, 1),
  jump("jogJump", 1.3, 7, 0.14, 2),
  jump("runJump", 1.4, 8, 0.25, 3.2),
  fall,
  idleShift, idleLook, idleStretch, idleWrist, idleScratch, idleHips, idleFolded, idleBend, idleShake,
  talking("talk", 7.5, {}),
  talking("talkOpen", 5.8, { wide: 0.45 }),
  talking("talkOneHand", 4.2, { oneHand: true, wide: 0.2 }),
  talking("talkGather", 9.6, { meet: true, wide: 0.3 }),
  talking("talkCount", 3.8, { oneHand: true, chop: true }),
  talking("talkLean", 5.5, { lean: 0.16, wide: 0.15 }),
  cheer, thumbsUp, shrug, bow, clap, nod, shakeHead, facepalm, salute, think, laugh, crouch, beckon, glanceBack,
  spin, twist, sideStep, armWave, getLow, kneeHop, shuffle, disco, highKick,
];

/** The dances, for a celebration: one is picked at random each time. */
export const CREW_DANCES = ["pump", "stomp", "spin", "twist", "sideStep", "armWave", "getLow", "kneeHop", "shuffle", "disco", "highKick"] as const satisfies readonly CrewAnimationName[];
/** What a person standing about does to pass the time, and when in company. */
export const CREW_IDLES = ["idle", "idleShift", "idleLook", "idleStretch", "idleWrist", "idleScratch", "idleHips", "idleFolded", "idleBend", "idleShake"] as const satisfies readonly CrewAnimationName[];
export const CREW_TALKS = ["talk", "talkOpen", "talkOneHand", "talkGather", "talkCount", "talkLean"] as const satisfies readonly CrewAnimationName[];
export const CREW_GESTURES = ["point", "wave", "cheer", "thumbsUp", "shrug", "bow", "clap", "nod", "shakeHead", "facepalm", "salute", "think", "laugh", "crouch", "beckon", "glanceBack"] as const satisfies readonly CrewAnimationName[];

export const CREW_ANIMATIONS = Object.fromEntries([idle, walk, type, point, wave, pump, stomp, ...MOVES].map((a) => [a.name, a])) as Record<CrewAnimationName, CrewAnimation>;

/** One requested dance per figure. The stage pauses its routine until the last pose blends back. */
export function createDockDance() {
  let last: CrewAnimation | undefined;
  let elapsed = 0;
  let playing = false;
  const blend = 0.3;
  return {
    get playing() { return playing; },
    start() {
      if (playing) return;
      const choices = CREW_DANCES.filter(name => name !== last?.name);
      last = CREW_ANIMATIONS[choices[Math.floor(Math.random() * choices.length)]!];
      elapsed = 0;
      playing = true;
    },
    frame(dt: number, rest: CrewPose): CrewPose {
      if (!playing || !last) return rest;
      elapsed += dt;
      const remaining = last.cycle + blend - elapsed;
      if (remaining <= 0) {
        playing = false;
        return rest;
      }
      const pose = last.pose(Math.min(elapsed, last.cycle));
      return blendPose(rest, pose, Math.min(1, elapsed / blend, remaining / blend));
    },
  };
}

/** Partway (`k` from 0 to 1, eased) from one pose to another: how one move turns into the next without a jump. */
export function blendPose(from: CrewPose, to: CrewPose, k: number): CrewPose {
  const e = EASES.inOut(Math.min(1, Math.max(0, k)));
  const out = { ...from, ...to };
  // A joint one of them leaves out is at rest (0) there.
  for (const key of Object.keys(out) as (keyof CrewPose)[]) out[key] = (from[key] ?? 0) + ((to[key] ?? 0) - (from[key] ?? 0)) * e;
  return out;
}

/** What a figure that stands about may play, and switch between at a tap, in turn. Typing at the desk is its own job. */
const NAMES: CrewAnimationName[] = ["idle", "walk", "point"];

/** The animation after `name`, in turn: what a tap on a figure switches it to. One at the desk stays at it. */
export function nextAnimation(name: CrewAnimationName): CrewAnimationName {
  const at = NAMES.indexOf(name);
  return at < 0 ? name : NAMES[(at + 1) % NAMES.length]!;
}

/** Drawn once per page load, so the same figure keeps its animation while the page is open, and gets a new one next time. */
const SEED = Math.floor(Math.random() * 0x7fffffff);

/**
 * A random animation for the figure called `key` (an agent's id): random on each page load, but the same for that
 * figure everywhere on the page, so its big view plays what the bar plays.
 */
export function pickAnimation(key: string): CrewAnimationName {
  let hash = SEED;
  for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0;
  return NAMES[Math.abs(hash) % NAMES.length];
}
