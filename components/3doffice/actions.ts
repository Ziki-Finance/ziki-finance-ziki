import { CREW_ANIMATIONS, type CrewAnimationName } from "@/components/agent-robots/crew-animations";
import type { Beat } from "./story";

const clamp = (x: number) => Math.min(1, Math.max(0, x));
export const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const pulse = (t: number, start: number, end: number) =>
  ease((t - start) / 0.75) * ease((end - t) / 0.75);

function gesture(name: string, fallback: CrewAnimationName): CrewAnimationName {
  return Object.hasOwn(CREW_ANIMATIONS, name) ? name as CrewAnimationName : fallback;
}

/** Physical beats within a shot. Time-limited operations (pour, press, sign) happen once. */
export function actionAt(beat: Beat, t: number, phase: number, company: boolean) {
  const { action, at, cue } = beat;
  const duration = beat.end - beat.start;
  const progress = t / duration;
  const [take, accent] = cue.split(" + ");
  const cycle = (t + phase) % 35;
  let name: CrewAnimationName = "idle";
  let time = t + phase;
  let clip = "";
  let item = "";
  let lift = 0;
  let reach = 0;
  let bend = 0;
  let slide = 0;
  let eating = false;
  let seated = at.seat;

  switch (action) {
    case "type": case "send": case "draw": case "mark":
      name = cycle < 29 ? "type" : "think";
      if (action === "mark" && !at.seat) {
        item = "sheet";
        name = "idle";
        reach = pulse(t, 1, 4);
      }
      break;
    case "stretch":
      seated = t < 0.45 || duration - t < 1;
      time = t - 1.4;
      if (time >= 0 && time < CREW_ANIMATIONS.idleStretch.cycle) name = "idleStretch";
      break;
    case "rise":
      seated = t < 0.45;
      break;
    case "window":
      name = "idleShift";
      break;
    case "listen": case "point": case "present": case "talk": {
      if (!company && beat.scene) break;
      // Give the listener space to reply, including the short exchange at the junction.
      const turn = t % 12;
      if (action === "listen") {
        if (company && !beat.scene?.remote && turn >= 6 && turn < 10) {
          time = turn - 6;
          name = "talkOneHand";
        } else if (company && turn >= 4 && turn < 6) {
          name = "nod";
          time = turn - 4;
        } else name = "idleLook";
      } else if (turn < 5.5) {
        name = gesture(accent ?? take, "talkOneHand");
        if (accent && (action !== "point" || turn >= 2.2)) clip = take;
        time = turn;
      } else if (!company && !at.seat) item = "sheet";
      break;
    }
    case "dance": case "join": {
      if (!company) break;
      const beatTime = t - (action === "dance" ? 1.5 : 2.1);
      if (beatTime < 0) name = "nod";
      else if (beatTime < 14.2) {
        const part = beatTime < 4.3 ? 0 : beatTime < 8.8 ? 1 : 2;
        clip = ["F_Dances_001", "F_Dances_004", "F_Dances_005"][part];
        name = part === 1 ? "twist" : "sideStep";
        time = beatTime - [0, 4.3, 8.8][part];
      } else name = "laugh";
      break;
    }
    case "settle": case "pack": case "clear": case "file": case "serve":
      name = "idleLook";
      reach = pulse(t % 9, 0, 3.8);
      bend = 0.12 * reach;
      if (action === "serve" && (t < 3 || duration - t < 2)) item = "tray";
      else if (action === "pack" || action === "file") item = "sheet";
      break;
    case "eat": {
      const bite = (t + phase) % 21;
      eating = t > 1 && duration - t > 4;
      if (eating && t > 6 && duration - t > 12 && bite < 4.5) {
        item = Math.floor((t + phase) / 21) % 4 === 3 ? "cup" : "bite";
        lift = pulse(bite, 0.45, 4.1);
      } else if (company && bite > 14 && bite < 16) name = "nod";
      else name = "idleLook";
      break;
    }
    case "brew": case "water":
      reach = pulse(t, 0.6, 3.5);
      if (action === "water") {
        item = "bottle";
        lift = pulse(progress * 12, 4, 6.7) + pulse(progress * 12, 7.5, 10.1);
      } else if (t > duration - 5) item = "cup";
      else if (t > 4) name = "idleShift";
      break;
    case "fill": case "garden":
      item = "can";
      if (action === "garden") {
        // Check the soil, pour, then tend the leaves and wipe the saucer.
        lift = pulse(t, 3, 10);
        const tidy = pulse((t - 10) % 12, 1, 6);
        bend = 0.52 * (lift + tidy) + 0.3 * pulse(t, 0, 3);
        reach = tidy + pulse(t, 0, 3);
      } else {
        bend = 0.34 * pulse(t, 0, 11);
        reach = pulse(t, 1, 6);
      }
      break;
    case "reach":
      bend = 0.64 * pulse(progress * 8, 0, 5);
      break;
    case "slip":
      seated = t < 15;
      slide = ease((t - 2) / 2) * ease((15 - t) / 6);
      break;
    case "help":
      bend = 0.42 * pulse(t, 2, 12);
      reach = pulse(t, 4, 14);
      break;
    case "handoff": case "receive":
      if ((action === "handoff") === (progress < 0.5)) item = "sheet";
      reach = pulse(progress * 10, 3, 7);
      break;
    case "board": case "shelf": case "copy":
      reach = pulse(t, 1, 4);
      if (action === "copy" && t > 5 && t < duration - 6) name = "idleShift";
      else if (duration - t < 6 && action !== "board") item = "sheet";
      break;
    case "camera":
      item = "camera";
      lift = pulse(t % 28, 1, 16);
      break;
    case "check": case "read":
      name = gesture(cue, "think");
      if (cycle > 7) name = "idleLook";
      if (!at.seat) item = "sheet";
      break;
  }
  return { name, time: Math.max(0, time), clip, item, lift, reach, bend, slide, eating, seated };
}
