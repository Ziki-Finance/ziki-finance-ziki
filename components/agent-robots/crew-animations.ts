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
};

export type CrewAnimationName = "idle" | "walk" | "type" | "point" | "wave" | "pump" | "stomp";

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

/** The dances, for a celebration: one is picked at random each time. */
export const CREW_DANCES = ["pump", "stomp"] as const satisfies readonly CrewAnimationName[];

export const CREW_ANIMATIONS: Record<CrewAnimationName, CrewAnimation> = { idle, walk, type, point, wave, pump, stomp };

/** Partway (`k` from 0 to 1, eased) from one pose to another: how one move turns into the next without a jump. */
export function blendPose(from: CrewPose, to: CrewPose, k: number): CrewPose {
  const e = EASES.inOut(Math.min(1, Math.max(0, k)));
  const out = { ...to };
  for (const key of Object.keys(to) as (keyof CrewPose)[]) out[key] = from[key] + (to[key] - from[key]) * e;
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
