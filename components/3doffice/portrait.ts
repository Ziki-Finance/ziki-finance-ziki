import type * as T from "three";
import { CREW_HEADS, CREW_LOOKS } from "@/components/agent-robots/crew-looks";
import { hex, type Shape } from "@/components/agent-robots/crew-shapes";
import type { Kit } from "./furniture";

function draw(ctx: CanvasRenderingContext2D, shape: Shape) {
  ctx.beginPath();
  ctx.globalAlpha = shape.alpha ?? 1;
  ctx.lineCap = ctx.lineJoin = "round";
  switch (shape.t) {
    case "rect": ctx.roundRect(shape.x, shape.y, shape.w, shape.h, shape.r ?? 0); break;
    case "circle": ctx.arc(shape.x, shape.y, shape.r, 0, Math.PI * 2); break;
    case "arc": ctx.arc(shape.x, shape.y, shape.r, shape.a0, shape.a1); break;
    case "ellipse": ctx.ellipse(shape.x, shape.y, shape.rx, shape.ry, 0, 0, Math.PI * 2); break;
    case "line":
    case "poly":
      for (let i = 0; i < shape.p.length; i += 2) ctx.lineTo(shape.p[i]!, shape.p[i + 1]!);
      if (shape.t === "poly") ctx.closePath();
  }
  if (shape.fill !== undefined) {
    ctx.fillStyle = hex(shape.fill);
    ctx.fill();
  }
  if (shape.stroke !== undefined) {
    ctx.lineWidth = shape.width ?? 1;
    ctx.strokeStyle = hex(shape.stroke);
    ctx.stroke();
  }
}

/** Full volume around the sprite's face, including the back seen at a workstation. */
export function portrait(kit: Kit, parent: T.Object3D, key: string) {
  const look = CREW_LOOKS[key]!;
  const c = look.colours;
  const { hair, hat, hatColour, species } = CREW_HEADS[key]!;
  const skull = new kit.THREE.Group();
  skull.position.y = 0.245;
  parent.add(skull);
  const oval = (x: number, y: number, z: number, w: number, h: number, d: number, colour: number) => {
    const mesh = kit.ball(skull, 1, [x, y, z], colour);
    mesh.scale.set(w, h, d);
    return mesh;
  };
  oval(0, 0, 0, 0.267, 0.295, 0.222, c.skin);
  kit.portrait(skull, key, (ctx) => look.head.forEach((shape) => draw(ctx, shape)));
  if (species && species !== "human") {
    for (const sign of [-1, 1]) oval(sign * 0.21, 0.209, 0.04, 0.074, 0.095, 0.07, c.skinShade);
    return;
  }
  for (const sign of [-1, 1]) oval(sign * 0.265, -0.02, 0.001, 0.066, 0.073, 0.05, c.skinShade);
  if (hair && hair !== "bald") {
    const long = ["long", "longcurly", "wavy", "locs", "braids", "hijab"].includes(hair);
    const curls = ["afro", "curly", "longcurly", "locs"].includes(hair);
    oval(0, long ? -0.013 : 0.065, 0.091, 0.285, long ? 0.356 : 0.25, 0.192, c.hair);
    oval(0, 0.2, 0.015, 0.277, 0.146, 0.212, c.hair);
    if (curls) {
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5;
        oval(0.223 * Math.cos(a), 0.094 + 0.201 * Math.sin(a), 0.125, 0.115, 0.117, 0.13, c.hair);
      }
    } else {
      oval(-0.078, 0.286, 0.106, 0.106, 0.022, 0.038, c.hairLit).rotation.z = 0.32;
    }
    if (hair === "bun" || hair === "ponytail")
      oval(0, 0.165, 0.273, 0.121, hair === "bun" ? 0.12 : 0.234, 0.115, c.hair);
    if (hair === "spacebuns" || hair === "pigtails")
      for (const sign of [-1, 1]) oval(sign * 0.24, hair === "spacebuns" ? 0.236 : -0.08, 0.147, 0.118, 0.143, 0.114, c.hair);
  }
  if (hat === "headphones") {
    for (const sign of [-1, 1]) oval(sign * 0.286, 0, 0.006, 0.065, 0.118, 0.103, hatColour ?? c.eye);
  } else if (hat && !["goggles", "flower", "headband"].includes(hat)) {
    oval(0, 0.245, 0.019, 0.302, 0.148, 0.26, hatColour ?? c.eye);
  }
}
