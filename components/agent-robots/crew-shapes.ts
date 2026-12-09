/**
 * The crew's heads as plain shapes (#avatar-library): one list per character, drawn the same way as SVG (the
 * avatar and the full figure, components/agent-avatar.tsx) and by PixiJS (the agents bar, pixi-crew.ts). Coordinates
 * are the head's own: the face spans x -9..9 and y -25..-5, with the chin near y -5 and the eyes at y -14.
 */

/** How a shape is painted: filled, or (for lines and arcs) stroked. */
export type Paint = { fill?: number; alpha?: number; stroke?: number; width?: number };

export type Shape = Paint &
  (
    | { t: "rect"; x: number; y: number; w: number; h: number; r?: number }
    | { t: "circle"; x: number; y: number; r: number }
    | { t: "ellipse"; x: number; y: number; rx: number; ry: number }
    /** A closed polygon: x, y pairs. */
    | { t: "poly"; p: number[] }
    /** An open line through x, y pairs. */
    | { t: "line"; p: number[] }
    /** Part of a circle, from angle a0 to a1 (radians, clockwise on screen). */
    | { t: "arc"; x: number; y: number; r: number; a0: number; a1: number }
  );

const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

function mix(colour: number, towards: number, amount: number): number {
  const channels = [16, 8, 0].map((shift) => {
    const from = (colour >> shift) & 0xff;
    const to = (towards >> shift) & 0xff;
    return clamp(from + (to - from) * amount);
  });
  return (channels[0]! << 16) | (channels[1]! << 8) | channels[2]!;
}

/** The colour in shade: `amount` of the way to black. */
export const darken = (colour: number, amount = 0.18) => mix(colour, 0x000000, amount);
/** The colour in light: `amount` of the way to white. */
export const lighten = (colour: number, amount = 0.2) => mix(colour, 0xffffff, amount);

export const hex = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;

/** An SVG path for an arc shape. */
export function arcPath(shape: { x: number; y: number; r: number; a0: number; a1: number }): string {
  const { x, y, r, a0, a1 } = shape;
  const sx = x + r * Math.cos(a0);
  const sy = y + r * Math.sin(a0);
  const ex = x + r * Math.cos(a1);
  const ey = y + r * Math.sin(a1);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${sx.toFixed(2)} ${sy.toFixed(2)} A${r} ${r} 0 ${large} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`;
}
