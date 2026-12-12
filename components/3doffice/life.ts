import type * as T from "three";
import { CREW_ANIMATIONS, CREW_DANCES, CREW_GESTURES, CREW_IDLES, CREW_TALKS, type CrewAnimation, type CrewAnimationName } from "@/components/agent-robots/crew-animations";
import type { Person } from "./person";
import type { Motion } from "./motion";
import { FACE } from "./layout";
import { open, pathBetween, randomSpot, type Spot } from "./floor";

/**
 * What the 3D office's people do (#1723), played from the shared animations (crew-animations.ts):
 *  - those standing about pass the time, and now and then walk somewhere else on the floor;
 *  - one person at a time walks over to someone at a desk; the two face each other and talk, and the visitor goes back;
 *  - now and then someone at a desk jumps up onto it and celebrates or dances, and climbs down again.
 * Nobody repeats themselves: each person goes through every animation of a kind (idling, talking, celebrating,
 * gesturing) before doing any of them again.
 *
 * Each person follows a list of steps (walk there, turn, play this, hop up); when it runs out they go back to what
 * people in their place do.
 */

/** Where someone belongs. */
type Home = { x: number; z: number; rot: number };
export type Actor = {
  person: Person;
  role: "desk" | "stand" | "sofa";
  home: Home;
  /** For one at a desk: where to stand on it, and their chair with the turn it has when it faces the desk. */
  deskTop?: Spot;
  chair?: T.Object3D;
  chairBase?: number;
};

const SPEED = 1.15; // metres a second, at a walk
const TURN = 7; // radians a second
const BLEND = 0.4; // seconds to ease from one move into the next
const DESK_TOP = 0.77;

const TYPE = CREW_ANIMATIONS.type;
type Move = CrewAnimationName | Motion;
type Activity = "idle" | "talk" | "gesture" | "party" | "walk";

/** Every animation of a kind in a shuffled order, dealt one at a time; all of them come up before any comes again. */
function deck(names: readonly Move[]): () => Move {
  let pile: Move[] = [];
  let last: Move | null = null;
  return () => {
    if (pile.length === 0) {
      pile = [...names];
      for (let i = pile.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pile[i], pile[j]] = [pile[j]!, pile[i]!];
      }
      // A new round does not open with what the last one closed on.
      if (pile.length > 1 && pile[pile.length - 1] === last) pile.unshift(pile.pop()!);
    }
    return (last = pile.pop()!);
  };
}

/** The shortest turn from one heading to another. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** The heading that looks from one spot towards another (a person looks down their own -z). */
const heading = (from: Spot, to: Spot) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** One thing to do: `tick` is called every frame with the time and the frame's length, and says when it is done. */
type Step = { begin?: (s: number) => void; tick: (s: number, dt: number) => boolean };

type Live = Actor & {
  steps: Step[];
  begun: boolean;
  /** In the middle of a visit or a celebration: not to be picked for another. */
  busy: boolean;
  seated: boolean;
  playing: CrewAnimation;
  since: number;
  loop: boolean;
  motion?: Motion;
  distance: number;
  next: Record<Activity, () => Move>;
  /** Where they are heading, so two do not pick the same spot. */
  bound: Spot | null;
};

export function makeLife(actors: Actor[]) {
  const cast: Live[] = actors.map((actor) => ({
    ...actor,
    steps: [],
    begun: false,
    busy: false,
    seated: actor.role !== "stand",
    playing: actor.role === "stand" ? CREW_ANIMATIONS.idle : TYPE,
    // Each starts a little way into its move, so they are not all in step.
    since: -Math.random() * 3,
    loop: true,
    distance: 0,
    next: { walk: deck(["walk"]), idle: deck(CREW_IDLES), talk: deck(CREW_TALKS), party: deck([...CREW_DANCES, "cheer", "clap"]), gesture: deck(CREW_GESTURES) },
    bound: null,
  }));
  function render(a: Live, elapsed: number, blend: number) {
    const cycle = a.motion?.duration ?? a.playing.cycle;
    const time = a.loop ? elapsed % cycle : Math.min(elapsed, cycle);
    const pose = a.playing.pose(time);
    if (a.role === "sofa") {
      pose.torso = 0.065 + 0.027 * Math.sin(elapsed * 1.8);
      pose.head += 0.26;
    }
    a.person.animate(pose, a.motion, time, a.seated, blend, a.playing === TYPE);
  }
  for (const a of cast) render(a, -a.since, 1);

  const at = (a: Live): Spot => [a.person.group.position.x, a.person.group.position.z];
  const play = (a: Live, name: Move, s: number, loop = false) => {
    a.person.capture();
    a.playing = typeof name === "string" ? CREW_ANIMATIONS[name] : CREW_ANIMATIONS.idle;
    a.motion = typeof name === "string" ? undefined : name;
    a.distance = 0;
    a.since = s;
    a.loop = loop;
  };

  // The steps.
  /** Play a move once through (or, looping, for `seconds`). */
  const perform = (a: Live, name: Move | (() => Move), seconds?: number): Step => {
    let until = 0;
    return {
      begin: (s) => {
        const chosen = typeof name === "function" ? name() : name;
        play(a, chosen, s, seconds !== undefined);
        until = s + (seconds ?? a.motion?.duration ?? a.playing.cycle);
      },
      tick: (s) => s >= until,
    };
  };
  /** Turn on the spot to a heading. */
  const face = (a: Live, to: number | (() => number)): Step => ({
    tick: (_s, dt) => {
      const left = turnTo(a.person.group.rotation.y, typeof to === "function" ? to() : to);
      a.person.group.rotation.y += Math.sign(left) * Math.min(Math.abs(left), TURN * dt);
      return Math.abs(left) < 0.02;
    },
  });
  /** Walk to a spot, round the furniture, turning into each leg of the way. */
  const walk = (a: Live, to: Spot | (() => Spot)): Step => {
    let way: Spot[] = [];
    return {
      begin: (s) => {
        const goal = typeof to === "function" ? to() : to;
        way = pathBetween(at(a), goal) ?? [goal];
        a.bound = goal;
        play(a, a.next.walk(), s, true);
      },
      tick: (_s, dt) => {
        const speed = a.motion ? Math.hypot(...a.motion.travel) / a.motion.duration : SPEED;
        let go = speed * dt;
        const pos = a.person.group.position;
        while (go > 0 && way.length) {
          const [x, z] = way[0]!;
          const far = Math.hypot(x - pos.x, z - pos.z);
          if (far <= go) {
            pos.x = x;
            pos.z = z;
            a.distance += far;
            go -= far;
            way.shift();
          } else {
            const left = turnTo(a.person.group.rotation.y, heading([pos.x, pos.z], [x, z]));
            a.person.group.rotation.y += Math.sign(left) * Math.min(Math.abs(left), TURN * 1.6 * dt);
            // They slow down while turning sharply, so nobody slides sideways.
            const pace = Math.abs(left) > 1 ? 0.25 : 1;
            a.distance += go * pace;
            pos.x += ((x - pos.x) / far) * go * pace;
            pos.z += ((z - pos.z) / far) * go * pace;
            go = 0;
          }
        }
        if (way.length === 0) a.bound = null;
        return way.length === 0;
      },
    };
  };
  /** Jump from where they are to a spot at a height: the spring and the landing are the jump's, the flight is this. */
  const hop = (a: Live, to: Spot, height: number): Step => {
    let start = 0;
    let from: [number, number, number] = [0, 0, 0];
    return {
      begin: (s) => {
        start = s;
        from = [a.person.group.position.x, a.person.group.position.y, a.person.group.position.z];
        play(a, "jump", s);
      },
      tick: (s) => {
        const k = Math.min(1, Math.max(0, (s - start - 0.6) / 0.65));
        const e = k * k * (3 - 2 * k);
        a.person.group.position.set(from[0] + (to[0] - from[0]) * e, from[1] + (height - from[1]) * e, from[2] + (to[1] - from[2]) * e);
        return s - start >= CREW_ANIMATIONS.jump.cycle;
      },
    };
  };
  const now = (run: (s: number) => void): Step => ({ begin: run, tick: () => true });
  const wait = (seconds: number): Step => {
    let until = 0;
    return { begin: (s) => (until = s + seconds), tick: (s) => s >= until };
  };

  // What people do when nothing else is asked of them.
  const usual = (a: Live): Step[] => {
    if (a.role === "desk") {
      return [
        now((s) => {
          if (a.seated && a.playing === TYPE) return;
          a.seated = true;
          play(a, "type", s, true);
        }),
        wait(1),
      ];
    }
    if (a.role === "sofa") return [{ tick: () => false }];
    const steps: Step[] = [perform(a, a.next.idle), perform(a, a.next.idle)];
    if (Math.random() < 0.5) steps.push(perform(a, a.next.gesture));
    // Then a wander to somewhere nobody else is, or is going.
    steps.push(
      walk(a, () => randomSpot(cast.filter((other) => other !== a).flatMap((other) => (other.bound ? [at(other), other.bound] : [at(other)])), 1.1) ?? at(a)),
      face(a, () => FACE.camera + between(-1.2, 1.2)),
      perform(a, "idle", between(1, 3)),
    );
    return steps;
  };

  // One visit at a time: someone walks over to a person at their desk, they talk, and the visitor goes back.
  let nextVisit = 4;
  let visiting = false;
  const visit = () => {
    const free = cast.filter((a) => !a.busy && a.role !== "sofa");
    const hosts = free.filter((a) => a.role === "desk" && a.seated);
    const host = hosts[Math.floor(Math.random() * hosts.length)];
    const guests = free.filter((a) => a !== host && (a.role === "stand" || a.seated));
    const guest = guests[Math.floor(Math.random() * guests.length)];
    if (!host || !guest) return;
    // Where the visitor stands: beside the host's chair, or behind it, whichever is open and nearest.
    const { x, z, rot } = host.home;
    const beside = ([[0.95, 0.15], [-0.95, 0.15], [0, 1.0], [0.9, 0.7], [-0.9, 0.7]] as const)
      .map(([across, back]): Spot => [x + across * Math.cos(rot) + back * Math.sin(rot), z - across * Math.sin(rot) + back * Math.cos(rot)])
      .filter((spot) => open(...spot))
      .sort((p, q) => Math.hypot(p[0] - at(guest)[0], p[1] - at(guest)[1]) - Math.hypot(q[0] - at(guest)[0], q[1] - at(guest)[1]))[0];
    if (!beside) return;
    visiting = true;
    host.busy = guest.busy = true;
    const hostSpot: Spot = [x, z];
    const back: Step[] =
      guest.role === "desk"
        ? [
            walk(guest, [guest.home.x, guest.home.z]),
            face(guest, guest.home.rot),
            now((t) => {
              guest.seated = true;
              play(guest, "type", t, true);
            }),
          ]
        : [];
    guest.steps = [
      // One at a desk gets up first.
      now((t) => {
        if (!guest.seated) return;
        guest.seated = false;
        play(guest, "idle", t, true);
      }),
      wait(guest.role === "desk" ? 0.6 : 0),
      walk(guest, beside),
      face(guest, heading(beside, hostSpot)),
      // The host turns their chair round to them, and they talk: each in their own way.
      now((t) => {
        host.steps = [face(host, heading(hostSpot, beside)), perform(host, host.next.talk), perform(host, host.next.talk), { tick: () => false }];
        host.begun = false;
        play(guest, "idle", t, true);
      }),
      { tick: () => Math.abs(turnTo(host.person.group.rotation.y, heading(hostSpot, beside))) < 0.05 },
      perform(guest, guest.next.talk),
      perform(guest, Math.random() < 0.5 ? "nod" : "thumbsUp"),
      now((t) => {
        play(host, "type", t, true);
        host.steps = [face(host, host.home.rot), now(() => (host.busy = false))];
        host.begun = false;
      }),
      ...back,
      now((t) => {
        guest.busy = false;
        visiting = false;
        nextVisit = t + between(3, 7);
      }),
    ];
    guest.begun = false;
  };

  // Now and then someone at a desk jumps up onto it and celebrates, then climbs down and gets back to work.
  let nextParty = 7;
  let partying = false;
  const party = () => {
    const sitters = cast.filter((a) => !a.busy && a.role === "desk" && a.seated && a.deskTop);
    const a = sitters[Math.floor(Math.random() * sitters.length)];
    if (!a?.deskTop) return;
    partying = true;
    a.busy = true;
    const seat: Spot = [a.home.x, a.home.z];
    a.steps = [
      now(() => (a.seated = false)),
      perform(a, "idle", 0.5),
      hop(a, a.deskTop, DESK_TOP),
      face(a, FACE.camera),
      perform(a, a.next.party),
      face(a, heading(a.deskTop, seat)),
      hop(a, seat, 0),
      face(a, a.home.rot),
      now((t) => {
        a.seated = true;
        play(a, "type", t, true);
        a.busy = false;
        partying = false;
        nextParty = t + between(5, 11);
      }),
    ];
    a.begun = false;
  };

  let started: number | null = null;
  return {
    spotOf: (person: Person): Spot => [person.group.position.x, person.group.position.z],
    load(motions: Motion[]) {
      const library = {
        walk: motions.filter((m) => /^[FM]_Walk_\d+$/.test(m.name)),
        idle: motions.filter((m) => m.name.includes("_Standing_Idle")),
        talk: motions.filter((m) => m.name.includes("_Talking_")),
        party: motions.filter((m) => m.name.includes("_Dances_")),
        gesture: motions.filter((m) => m.name.includes("_Standing_Expressions_")),
      };
      for (const a of cast) {
        for (const key of Object.keys(library) as Activity[]) {
          if (library[key].length) a.next[key] = deck(library[key]);
        }
        // A stander may already have queued procedural idles while the file loaded.
        if (a.role === "stand" && !a.busy && !a.bound) a.steps = [];
      }
    },
    update(clock: number, dt: number) {
      // Time runs from the first frame, so the first visit and celebration come a few seconds in.
      started ??= clock;
      const s = clock - started;
      if (!visiting && s > nextVisit) {
        visit();
        if (!visiting) nextVisit = s + 1;
      }
      if (!partying && s > nextParty) {
        party();
        if (!partying) nextParty = s + 1;
      }
      for (const a of cast) {
        if (a.steps.length === 0) {
          a.steps = usual(a);
          a.begun = false;
        }
        // Steps that finish at once (a turn already made, a thing to set) do not each cost a frame.
        for (let guard = 0; guard < 8 && a.steps.length; guard++) {
          const step = a.steps[0]!;
          if (!a.begun) {
            a.begun = true;
            step.begin?.(s);
          }
          // A step may hand over a new list (a visit starting): then this one is no longer the first.
          if (a.steps[0] !== step) continue;
          if (!step.tick(s, dt)) break;
          if (a.steps[0] === step) a.steps.shift();
          a.begun = false;
        }
        const elapsed = s - a.since;
        // The walking clock follows the ground covered, including when turning a corner.
        const distance = a.motion && a.loop ? Math.hypot(...a.motion.travel) : 0;
        const t = distance && a.motion ? a.distance * a.motion.duration / distance : elapsed;
        render(a, t, Math.min(1, elapsed / BLEND));
        // Their chair turns with them while they are on it, and stays as they left it when they get up.
        if (a.chair && a.seated) a.chair.rotation.y = a.person.group.rotation.y - (a.chairBase ?? 0);
      }
    },
  };
}
