import type * as T from "three";
import { CREW_ANIMATIONS } from "@/components/agent-robots/crew-animations";
import { actionAt, ease } from "./actions";
import type { Motion } from "./motion";
import type { Person } from "./person";
import type { Part, Point, Scene, Station, Story, Walk } from "./story";

export type Actor = { person: Person; part: Part; index: number };

const heading = (a: Point, b: Point) => Math.atan2(a.x - b.x, a.z - b.z);
const difference = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const blendTime = 0.48;

/** Sample by distance along the marked polyline. Looking into a corner doesn't cut the corner. */
function onPath(walk: Walk, now: number) {
  const { path, depart, arrive, length } = walk;
  const distance = length * Math.min(1, Math.max(0, (now - depart) / (arrive - depart)));
  let i = 1;
  while (i < path.length - 1 && path[i].distance < distance) i++;
  const a = path[i - 1], b = path[i];
  const k = (distance - a.distance) / (b.distance - a.distance);
  const x = a.x + (b.x - a.x) * k;
  const z = a.z + (b.z - a.z) * k;
  let rot = heading(a, b);
  if (i < path.length - 1) {
    rot += difference(rot, heading(b, path[i + 1])) * ease(1 - (b.distance - distance) / 0.24);
  }
  return { x, z, rot, distance };
}

/** A visitor whose only appointment is cancelled stays at the original seat. */
function schedule(part: Part, paired: (scene: Scene) => boolean) {
  const beats = part.beats.slice();
  for (const [i, beat] of beats.entries()) {
    if (!beat.scene || paired(beat.scene) || beat.action === "eat") continue;
    const inbound = beats[i - 1];
    let last = i + 1;
    if (beats[last]?.action === "reset") last++;
    const outbound = beats[last];
    if (inbound?.walk && outbound?.walk && inbound.walk.from === outbound.at && !beat.at.seat) {
      const first = beats[i - 2]?.action === "rise" ? i - 2 : i - 1;
      for (let j = first; j <= last; j++) {
        const { start, end } = beats[j];
        beats[j] = { start, end, at: outbound.at, action: "read", cue: "think" };
      }
    } else {
      beats[i] = { ...beat, scene: undefined, action: "check", cue: "idleLook" };
    }
  }
  return beats;
}

/** One absolute clock drives the entire cast. Seeking never replays the intervening actions. */
export function makeLife(story: Story, actors: Actor[], chairs: Map<string, T.Group>) {
  const library = new Map<string, Motion>();
  const occupied = new Set(actors.map((a) => a.part.id));
  const paired = (scene: Scene) => scene.people.filter((id) => occupied.has(id)).length >= 2;
  const cast = actors.map(({ person, part }) => ({
    person, part, beats: schedule(part, paired), phase: (part.id.charCodeAt(0) * 7.83) % 29,
    previous: "", since: 0,
  }));
  const scenes = story.scenes.filter((scene) => paired(scene) ||
    cast.some((a) => a.beats.some((b) => b.scene === scene && b.action === "eat")));
  const solo = new Map([
    ["copy", "Photocopying"], ["garden", "Watering the plants"], ["stretch", "Stretch break"],
    ["brew", "Coffee break"], ["water", "Water cooler"], ["camera", "Camera setup"],
  ]);
  const shotsByTime = cast.flatMap((actor) => actor.beats).sort((a, b) => a.start - b.start);
  for (const [action, title] of solo) {
    const beat = shotsByTime.find((b) => b.action === action && (action !== "brew" || b.at.id === "CF"));
    if (beat && !scenes.some((scene) => scene.start === beat.start))
      scenes.push({ start: beat.start, end: beat.end, title, remote: false, people: [] });
  }
  scenes.sort((a, b) => a.start - b.start);
  let lastTime = -1;
  function update(now: number) {
    const dt = now - lastTime;
    const seek = lastTime < 0 || dt < 0 || dt > 0.4;
    lastTime = now;
    const shots = cast.map(({ beats }) => {
      const current = beats.findIndex((b) => now < b.end);
      return current < 0 ? beats.length - 1 : current;
    });
    // A seat belongs to whoever is using it now, including a guest during lunch.
    for (const [id, chair] of chairs) {
      const at = story.stations.get(id)!;
      chair.rotation.y = at.rot;
      chair.position.set(at.x - Math.sin(at.rot) * 0.19, 0, at.z - Math.cos(at.rot) * 0.19);
    }
    cast.forEach((actor, index) => {
      const { person, beats, phase, part } = actor;
      const i = shots[index];
      const beat = beats[i], prev = beats[i - 1], next = beats[i + 1];
      const { at, walk, scene } = beat;
      const t = now - beat.start;
      const partner = scene && !scene.remote ? cast.findIndex((a, j) =>
        j !== index && a.beats[shots[j]].scene === scene) : -1;
      const company = Boolean(scene && paired(scene));
      const body = actionAt(beat, t, phase, company);
      let { x, z, rot } = at;
      let seat: Station | undefined = at.seat ? at : undefined;
      let chairOut = body.seated ? 1 : 0;
      let roll = 0;
      let distance = 0;
      const group = person.group;
      if (walk) {
        const { from, depart, arrive } = walk;
        const path = onPath(walk, now);
        x = path.x;
        z = path.z;
        distance = path.distance;
        seat = now < depart ? from : now >= arrive ? at : undefined;
        body.seated = false;
        body.item = walk.carry;
        if (now < depart) {
          const left = depart - now;
          const rising = prev?.action === "rise";
          body.seated = from.seat && !rising && left > 1.22;
          chairOut = rising ? 0 : ease((left - 0.36) / 0.88);
          rot = from.rot + difference(from.rot, path.rot) * ease(1 - left / 0.64);
        } else if (now >= arrive) {
          rot = path.rot + difference(path.rot, at.rot) * ease((now - arrive) / 0.6);
          chairOut = ease((now - arrive - 0.4) / 0.85);
          body.seated = at.seat && now - arrive >= 1.08;
        } else {
          rot = path.rot;
          body.name = "walk";
          body.clip = beat.cue;
          body.time = distance / 1.12;
        }
      } else {
        if (partner >= 0) {
          const other = cast[partner].beats[shots[partner]].at;
          const angle = difference(at.rot, heading(at, other));
          // A sofa or dining chair stays facing its table. Let the head turn instead.
          if (!at.seat || at.id.startsWith("D")) rot += angle;
        }
        if (beat.action === "stretch" || beat.action === "rise")
          chairOut = 1 - ease((t - 0.35) / 0.75) * (beat.action === "rise" ? 1 : ease((beat.end - now - 0.7) / 0.7));
        if (beat.action === "reach" && next?.action === "slip") {
          rot += Math.PI / 2 * ease(t / 1.5);
        } else if (beat.action === "slip" || prev?.action === "slip") {
          const back = beat.action === "slip" ? ease(t / 2) : 1;
          roll = 0.19 * back;
          z += 0.39 * back;
          x -= 0.11 * back;
          rot = Math.PI;
          chairOut = 1;
          if (prev?.action === "slip") body.seated = false;
        } else if (beats[i - 2]?.action === "slip" && t < 2) {
          roll = 0.19 * (1 - ease(t / 1.3));
          z += 0.39 * (1 - ease(t / 1.3));
          x -= 0.11 * (1 - ease(t / 1.3));
          if (t < 1.3) body.seated = false;
        }
        // Keep the carried object through pauses at the destination and between walks.
        if (prev?.walk?.carry && t < 1.5) body.item = prev.walk.carry;
        if (next?.walk?.carry && beat.end - now < 1.2) body.item = next.walk.carry;
        if (part.id === "W" && ["EA", "EB", "PK"].includes(at.id) &&
            (beat.action === "receive" || beat.action === "pack" || beat.action === "handoff" || beat.action === "reset"))
          body.item = "box";
        if (prev?.walk?.carry === "cup" && beat.action === "window") {
          body.item = "cup";
          body.lift = ease(t - 4) * ease(8 - t);
        }
      }
      group.position.set(x, 0, z);
      const turn = difference(group.rotation.y, rot);
      group.rotation.y = seek ? rot : group.rotation.y + Math.sign(turn) * Math.min(Math.abs(turn), dt * 7);
      if (seat?.seat) {
        const chair = chairs.get(seat.id);
        if (chair) {
          const tuck = 0.19 * (1 - chairOut);
          chair.position.set(seat.x - Math.sin(seat.rot) * tuck, 0, seat.z - Math.cos(seat.rot) * tuck - roll);
          if (seat.id.startsWith("D") && body.seated && !body.slide) chair.rotation.y = group.rotation.y;
          if (roll > 0) chair.rotation.y = Math.PI;
        }
      }
      const motion = library.get(body.clip);
      const anim = CREW_ANIMATIONS[body.name];
      const cycle = motion?.duration ?? anim.cycle;
      const stride = motion && body.name === "walk" ? Math.hypot(...motion.travel) : 0;
      const time = (stride ? distance * cycle / stride : body.time) % cycle;
      const state = [i, body.name, motion?.name, body.seated, body.item].join("/");
      if (actor.previous !== state || seek) {
        person.capture();
        actor.previous = state;
        actor.since = seek ? now - blendTime : now;
      }
      const pose = { ...anim.pose(time) };
      if (body.reach) {
        pose.backShoulder = -0.15 - body.reach * (beat.action === "board" ? 1.66 : 0.98);
        pose.backElbow = -0.38;
      }
      pose.torso += body.bend;
      if (seat?.id.startsWith("S") && body.seated) pose.head += 0.2;
      if (company && partner >= 0 && at.seat && !at.id.startsWith("D")) {
        const target = cast[partner].beats[shots[partner]].at;
        pose.headTurn = Math.max(-0.66, Math.min(0.66, difference(at.rot, heading(at, target)))) *
          (body.eating ? ease(Math.sin((t + phase) * 0.4)) : 1);
      }
      person.animate(pose, motion, time, {
        seat: body.seated && seat ? seat.id : "", typing: body.name === "type",
        item: body.item, lift: body.lift, eating: body.eating, slide: body.slide,
      }, Math.min(1, (now - actor.since) / blendTime));
    });
  }
  update(0);
  return {
    scenes,
    shotsByTime,
    update,
    load(motions: Motion[]) {
      for (const motion of motions) library.set(motion.name, motion);
      lastTime = -1;
    },
  };
}
