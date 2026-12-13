"use client";

import { useEffect, useRef, type RefObject } from "react";
import type * as Pixi from "pixi.js";
import { blendPose, createDockDance, CREW_ANIMATIONS, CREW_DANCES, type CrewAnimation, type CrewAnimationName } from "@/components/agent-robots/crew-animations";
import { CREW_LOOKS, CREW_SIZE, type CrewLookName, type CrewPose } from "@/components/agent-robots/crew-rig";
import { buildCrew, hipsAbove, type Crew } from "@/components/agent-robots/pixi-crew";
import { buildScenery } from "@/components/agent-robots/crew-scenery";

/**
 * One figure on the stage: which character, playing which animation, and how deep in the scene. One at the back
 * stands smaller and a little higher up, behind the others, so the scene has depth. In a working day (`routine`),
 * one that `celebrates` has something to tell: out on its walk it dances instead of waving.
 */
export type CrewMember = { look: CrewLookName; animation: CrewAnimationName; depth?: "back"; celebrates?: boolean };

/** Walking speed, in drawing units a second. */
const WALK_SPEED = 16;
/** How much smaller a figure at the back is, and how much higher it stands (drawing units). */
const BACK_SCALE = 0.8;
const BACK_LIFT = 6;
/** A back figure's spot is this share of a front one's; the front spots overlap the last of it by BACK_OVERLAP. */
const BACK_SLOT = 0.75;
const BACK_OVERLAP = 0.3;
/** From a figure's hips to the top of its head, standing (drawing units). */
const HEAD_TOP = 43;

/** The working day, in seconds (#dock-others): working at the desk, getting up, then off for a walk and a wave. */
const WORK_S = 15;
const STAND_S = 0.9;
/** How long one move takes to turn into the next: getting up and sitting down are slower than the rest. */
const RISE_BLEND_S = 0.7;
const BLEND_S = 0.25;
/** The back walking lane: a little higher and smaller, behind the desks and anyone in the front lane. */
const LANE_LIFT = 3;
const LANE_SHRINK = 0.08;
/** Drawing order: the back lane, the desks, anyone at a desk, the front lane. */
const Z = { backLane: 0, desk: 1, atDesk: 2, frontLane: 3 } as const;

/** How wide a stage for `members` is, in drawing units: the back spots first, then the front ones. */
export function crewStageWidth(members: CrewMember[], slotWidth: number): number {
  const backs = members.filter((member) => member.depth === "back").length;
  const fronts = members.length - backs;
  const back = slotWidth * BACK_SLOT;
  return backs ? backs * back - back * BACK_OVERLAP + fronts * slotWidth : fronts * slotWidth;
}

/** Where each member's spot is centred, in drawing units, in the members' order. */
function slotCentres(members: CrewMember[], slotWidth: number): number[] {
  const back = slotWidth * BACK_SLOT;
  const backs = members.filter((member) => member.depth === "back").length;
  const frontStart = backs ? backs * back - back * BACK_OVERLAP : 0;
  let b = 0;
  let f = 0;
  return members.map((member) => (member.depth === "back" ? b++ * back + back / 2 : frontStart + f++ * slotWidth + slotWidth / 2));
}

/** Where a figure is in its working day: at its desk, standing up, on a break at the desk (idle or dancing), or out
 * on a walk (off, waving, back). */
type Phase = "work" | "stand" | "break" | "away" | "wave" | "back";

/** A stand at the desk without dancing, in seconds. */
const IDLE_BREAK_S = 4;
/** Walks are rare: one at a time, never two starting within a minute, and each figure goes again after one to five
 * minutes (the first after a minute). */
const WALK_GAP_S = 60;
const WALK_EVERY_MIN_S = 60;
const WALK_EVERY_MAX_S = 300;

/** How far apart the figures' days run, in seconds, so they never all get up and celebrate at once; plus a little chance. */
const DAY_STAGGER_S = 9.5;
const DAY_JITTER_S = 3;

/**
 * A PixiJS stage of jointed crew members (#dock-others): `members` side by side, each in its own spot `slotWidth` wide,
 * standing on the stage's floor, drawn smooth and sharp at any screen density. One stage, one canvas, however many
 * stand on it. Drawn at `scale` times its real size. For anyone who prefers less motion they all keep still.
 *
 * Each plays its own animation (crew-animations.ts); one that moves, such as walking, paces up and down its spot
 * (`pace` either side of its middle), turning at each end, out of step with the others. Those at the back are drawn
 * first, so the front ones pass in front of them.
 *
 * With `routine`, each instead lives a working day, over and over, mostly at its desk: about 15 seconds typing,
 * then it stands up for a break and sits back down. On a break one that `celebrates` (every other time) dances, one
 * of the dances picked at random, and `onCelebrate` hears when it starts and stops, so what it has to tell can show
 * over its name meanwhile; otherwise it just stands a while. Now and then, instead of a break, it goes for a walk:
 * off somewhere along the stage, a wave, and back to sit down. Walks are rare: one at a time, a minute apart at
 * least, each figure going again after one to five minutes. Their desks stay where they are. Walking, they keep to
 * one of two lanes, so if two ever pass, one walks behind the other. Each figure's day runs well apart from the
 * others', so they take their turns.
 *
 * `onMove` hears where each figure is, in screen pixels from the stage's top left (the
 * middle of its feet across, the top of its head down), whenever that changes, so a name can follow it.
 *
 * With `scenery`, light blue clouds drift by behind the crew (crew-scenery.ts).
 *
 * Pixi loads only in the browser, after the page appears.
 */
export function CrewStage({
  members,
  slotWidth = CREW_SIZE.width,
  height = CREW_SIZE.height,
  scale = 1,
  pace = 0,
  className,
  onMove,
  onCelebrate,
  danceRef,
  scenery = false,
  routine = false,
}: {
  members: CrewMember[];
  slotWidth?: number;
  height?: number;
  scale?: number;
  pace?: number;
  className?: string;
  onMove?: (index: number, x: number, top: number) => void;
  onCelebrate?: (index: number, celebrating: boolean) => void;
  danceRef?: RefObject<((index: number) => void) | null>;
  scenery?: boolean;
  routine?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const width = crewStageWidth(members, slotWidth);
  // The cast as one value, so the stage is rebuilt only when it really changes.
  const cast = members.map((member) => `${member.look}:${member.animation}:${member.depth ?? "front"}:${member.celebrates ? 1 : 0}`).join(",");
  const moved = useRef(onMove);
  const cheered = useRef(onCelebrate);
  useEffect(() => {
    moved.current = onMove;
    cheered.current = onCelebrate;
  });

  useEffect(() => {
    let cancelled = false;
    let app: Pixi.Application | null = null;
    const cue: CrewMember[] = cast
      ? cast.split(",").map((entry) => {
          const [look, animation, depth, celebrates] = entry.split(":") as [CrewLookName, CrewAnimationName, string, string];
          return { look, animation, depth: depth === "back" ? ("back" as const) : undefined, celebrates: celebrates === "1" };
        })
      : [];
    const centres = slotCentres(cue, slotWidth);
    void (async () => {
      const P = await import("pixi.js");
      const stage = new P.Application();
      await stage.init({
        width: width * scale,
        height: height * scale,
        backgroundAlpha: 0,
        antialias: true,
        resolution: Math.max(window.devicePixelRatio || 1, 2),
        autoDensity: true,
      });
      if (cancelled || !host.current) {
        stage.destroy(true, { children: true });
        return;
      }
      app = stage;
      stage.canvas.style.display = "block";
      stage.stage.scale.set(scale);
      stage.stage.sortableChildren = true;
      host.current.appendChild(stage.canvas);

      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const scene = scenery ? buildScenery(P, width, height) : null;
      if (scene) {
        scene.back.zIndex = -1;
        stage.stage.addChild(scene.back);
      }
      const floor = scene ? scene.floor : height;
      const { type, idle, walk, wave } = CREW_ANIMATIONS;

      type Figure = {
        crew: Crew;
        animation: CrewAnimation;
        t: number;
        /** Pacing: how far from the middle of its spot. */
        x: number;
        dir: 1 | -1;
        size: number;
        floor: number;
        centre: number;
        /** Where it is across the stage, and its pose, this frame. */
        pos: number;
        pose: CrewPose;
        /** The working day: where it is in it, for how long, where it sits and where it is walking to. */
        phase: Phase;
        phaseT: number;
        seat: number;
        target: number;
        /** Turning one move into the next: the pose it left, how long ago, and how long the turn takes. */
        from: CrewPose | null;
        blendT: number;
        blendFor: number;
        /** Its walking lane: 0 in front, 1 at the back, and how far it has moved over. */
        lane: 0 | 1;
        laneAt: number;
        /** Whether it dances on its breaks, how many breaks it has had, what it is doing on this one, and when it may
         * next go for a walk (seconds into the stage's life). */
        celebrates: boolean;
        breaks: number;
        breakMove: CrewAnimation;
        dancing: boolean;
        requestedDance: ReturnType<typeof createDockDance>;
        nextWalkAt: number;
        seen: string;
      };
      const figures: Figure[] = cue.map((member, i) => {
        const crew = buildCrew(P, CREW_LOOKS[member.look]);
        const start = routine ? type : CREW_ANIMATIONS[member.animation];
        const back = member.depth === "back";
        const size = back ? BACK_SCALE : 1;
        const centre = centres[i]!;
        return {
          crew,
          animation: start,
          // Each starts at its own point in its sequence and its spot, so they never move in step.
          t: (i * 0.37) % start.cycle,
          x: start.moves ? ((i * 13) % (2 * pace + 1)) - pace : 0,
          dir: (routine || i % 2 === 0 ? 1 : -1) as 1 | -1,
          size,
          floor: back ? floor - BACK_LIFT : floor,
          centre,
          pos: centre,
          pose: start.pose(0),
          phase: "work",
          // Working, each gets up at its own time, well apart: the first after 15 seconds or so, the next about 9.5
          // seconds after that, and so on (it starts with that much more work to do).
          phaseT: -(i * DAY_STAGGER_S + Math.random() * DAY_JITTER_S),
          seat: centre + type.offset * size,
          target: centre,
          from: null,
          blendT: 0,
          blendFor: BLEND_S,
          lane: 0,
          laneAt: 0,
          celebrates: member.celebrates === true,
          breaks: 0,
          breakMove: CREW_ANIMATIONS.idle,
          dancing: false,
          requestedDance: createDockDance(),
          // The first may walk after a minute; the others after one to five minutes.
          nextWalkAt: i === 0 ? WALK_EVERY_MIN_S : WALK_EVERY_MIN_S + Math.random() * (WALK_EVERY_MAX_S - WALK_EVERY_MIN_S),
          seen: "",
        };
      });
      for (const [i, figure] of figures.entries()) {
        figure.crew.station.zIndex = Z.desk;
        figure.crew.root.zIndex = cue[i]!.depth === "back" ? Z.backLane : Z.atDesk;
        stage.stage.addChild(figure.crew.station, figure.crew.root);
      }

      /** Seconds since the stage started, and when the last walk began (none yet: the first may go after a minute). */
      let clock = 0;
      let lastWalk = 0;

      /** Starts the next part of a figure's day, turning from the pose it is in over `blendFor` seconds. */
      const enter = (figure: Figure, phase: Phase, blendFor = BLEND_S) => {
        figure.phase = phase;
        figure.phaseT = 0;
        figure.from = figure.pose;
        figure.blendT = 0;
        figure.blendFor = blendFor;
      };

      /** Somewhere to walk off to: well away from its desk, towards the side with more room. */
      const walkTarget = (figure: Figure) => {
        const margin = 10;
        const room = { left: figure.seat - margin, right: width - margin - figure.seat };
        const right = room.right >= room.left;
        const far = Math.max(25, (right ? room.right : room.left) * (0.55 + Math.random() * 0.45));
        return Math.min(width - margin, Math.max(margin, figure.seat + (right ? far : -far)));
      };

      /** The front lane when nobody else is out walking in it, else the back lane. */
      const laneFor = (figure: Figure): 0 | 1 =>
        figures.some((other) => other !== figure && other.phase !== "work" && other.phase !== "stand" && other.lane === 0) ? 1 : 0;

      /** Whether anyone is out walking (only one goes at a time). */
      const outWalking = () => figures.some((figure) => figure.phase === "away" || figure.phase === "wave" || figure.phase === "back");

      /** After a stand at the desk: off for a walk if it is its turn, else a break at the desk. */
      const afterStanding = (figure: Figure, i: number) => {
        if (clock >= figure.nextWalkAt && clock - lastWalk >= WALK_GAP_S && !outWalking()) {
          lastWalk = clock;
          figure.nextWalkAt = clock + WALK_EVERY_MIN_S + Math.random() * (WALK_EVERY_MAX_S - WALK_EVERY_MIN_S);
          figure.target = walkTarget(figure);
          figure.dir = figure.target >= figure.pos ? 1 : -1;
          figure.lane = laneFor(figure);
          enter(figure, "away");
          return;
        }
        // At the desk: every other break, one with deliveries today dances and says so; otherwise it just stands a while.
        figure.breaks += 1;
        if (figure.celebrates && figure.breaks % 2 === 1) {
          figure.breakMove = CREW_ANIMATIONS[CREW_DANCES[Math.floor(Math.random() * CREW_DANCES.length)]!];
          figure.dancing = true;
          cheered.current?.(i, true);
        } else {
          figure.breakMove = idle;
          figure.dancing = false;
        }
        enter(figure, "break");
      };

      /** Back to work: sit down, and work a little longer or shorter than last time so the turns drift apart. */
      const sitDown = (figure: Figure) => {
        figure.dir = 1;
        figure.lane = 0;
        enter(figure, "work", RISE_BLEND_S);
        figure.phaseT = -Math.random() * DAY_JITTER_S;
      };

      const live = (figure: Figure, i: number, dt: number) => {
        figure.phaseT += dt;
        let pose: CrewPose = figure.pose;
        switch (figure.phase) {
          case "work":
            figure.pos = figure.seat;
            figure.dir = 1;
            pose = type.pose(Math.max(0, figure.phaseT) % type.cycle);
            if (figure.phaseT >= WORK_S) enter(figure, "stand", RISE_BLEND_S);
            break;
          case "stand":
            pose = idle.pose(figure.phaseT);
            if (figure.phaseT >= STAND_S) afterStanding(figure, i);
            break;
          case "break": {
            const length = figure.dancing ? figure.breakMove.cycle : IDLE_BREAK_S;
            pose = figure.breakMove.pose(figure.phaseT);
            if (figure.phaseT >= length) {
              if (figure.dancing) cheered.current?.(i, false);
              figure.dancing = false;
              sitDown(figure);
            }
            break;
          }
          case "away":
          case "back": {
            figure.pos += figure.dir * WALK_SPEED * dt;
            pose = walk.pose(figure.phaseT);
            if ((figure.target - figure.pos) * figure.dir <= 0) {
              figure.pos = figure.target;
              if (figure.phase === "away") enter(figure, "wave");
              else sitDown(figure);
            }
            break;
          }
          case "wave":
            pose = wave.pose(figure.phaseT);
            if (figure.phaseT >= wave.cycle) {
              figure.target = figure.seat;
              figure.dir = figure.target >= figure.pos ? 1 : -1;
              enter(figure, "back");
            }
            break;
        }
        // The device stays on the desk while they work.
        figure.crew.setDevice(figure.phase !== "work");
        if (figure.from) {
          figure.blendT += dt;
          if (figure.blendT >= figure.blendFor) figure.from = null;
          else pose = blendPose(figure.from, pose, figure.blendT / figure.blendFor);
        }
        figure.pose = pose;
        // Moving over to its lane, or back to the desks.
        const walking = figure.phase === "away" || figure.phase === "wave" || figure.phase === "back";
        const laneGoal = walking ? figure.lane : 0;
        figure.laneAt += Math.sign(laneGoal - figure.laneAt) * Math.min(Math.abs(laneGoal - figure.laneAt), dt * 4);
        figure.crew.root.zIndex = !walking ? Z.atDesk : figure.lane === 1 ? Z.backLane : Z.frontLane;
      };

      const pacing = (figure: Figure, dt: number) => {
        figure.t += dt;
        if (figure.animation.moves && pace > 0) {
          figure.x += figure.dir * WALK_SPEED * dt;
          if (Math.abs(figure.x) >= pace) {
            figure.x = Math.sign(figure.x) * pace;
            figure.dir = figure.x > 0 ? -1 : 1;
          }
        }
        figure.pos = figure.centre + (figure.animation.offset + figure.x) * figure.size;
        figure.pose = figure.animation.pose(figure.t);
      };

      const draw = (figure: Figure, i: number, pose: CrewPose) => {
        const desk = routine || figure.animation.props === "desk";
        figure.crew.station.visible = desk;
        if (!routine) figure.crew.setDevice(figure.animation.props === "device");
        // The desk stands where they sit, the same size as them.
        const seatAt = routine ? figure.seat : figure.pos;
        figure.crew.station.position.set(seatAt, figure.floor + hipsAbove(0) * figure.size);
        figure.crew.station.scale.set(figure.size);
        // In the back lane a little higher and smaller.
        const size = figure.size * (1 - LANE_SHRINK * figure.laneAt);
        // hipsAbove(0) is how far above its floor a full-size figure's hips are (a negative number).
        const hips = figure.floor - LANE_LIFT * figure.laneAt + hipsAbove(0) * size;
        figure.crew.root.position.set(figure.pos, hips);
        // Facing the way it walks; standing, it keeps facing the way it last went.
        figure.crew.root.scale.set(figure.dir * size, size);
        figure.crew.setPose(pose);
        // Where its name goes: over its head, wherever it is.
        const atX = Math.round(figure.pos * scale);
        const atTop = Math.round((hips - (HEAD_TOP + pose.bob) * size) * scale);
        const seen = `${atX},${atTop}`;
        if (seen !== figure.seen) {
          figure.seen = seen;
          moved.current?.(i, atX, atTop);
        }
      };

      const step = (dt: number) => {
        if (!still) {
          clock += dt;
          scene?.drift(dt);
        }
        figures.forEach((figure, i) => {
          // Freeze the exact pose, seat, walking lane and timers. A tap never signals a delivery.
          if (figure.requestedDance.playing) {
            draw(figure, i, figure.requestedDance.frame(dt, figure.pose));
            return;
          }
          if (still && dt > 0) return;
          if (routine) live(figure, i, dt);
          else pacing(figure, dt);
          draw(figure, i, figure.pose);
        });
      };

      step(0);
      if (danceRef && routine) {
        danceRef.current = (i) => {
          const figure = figures[i];
          if (!figure || figure.dancing || figure.requestedDance.playing) return;
          figure.requestedDance.start();
          if (still) stage.ticker.start();
        };
      }
      stage.ticker.add((ticker) => {
        step(Math.min(ticker.deltaMS / 1000, 0.1));
        // Reduced motion keeps the dock still except for the dance explicitly requested.
        if (still && !figures.some(f => f.requestedDance.playing)) stage.ticker.stop();
      });
      if (still) {
        stage.render();
        stage.ticker.stop();
      }
    })();
    return () => {
      cancelled = true;
      if (danceRef) danceRef.current = null;
      app?.destroy(true, { children: true });
    };
  }, [cast, slotWidth, width, height, scale, pace, scenery, routine, danceRef]);

  return <div ref={host} aria-hidden="true" className={className} style={{ width: width * scale, height: height * scale }} />;
}
