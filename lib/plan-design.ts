import { z } from "zod";

export const MAX_DESIGN_ARROWS = 12;
const coordinate = z.number().min(0).max(1);
const bounds = { x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate };
export const designArrows = z.array(z.union([
  z.object({ ...bounds, kind: z.literal("arrow").optional() }).strict().refine(a => a.x1 !== a.x2 || a.y1 !== a.y2),
  z.object({ ...bounds, kind: z.literal("rectangle") }).strict().refine(a => a.x1 !== a.x2 && a.y1 !== a.y2),
  z.object({ ...bounds, kind: z.literal("freehand"), points: z.array(z.tuple([coordinate, coordinate])).min(2).max(512) }).strict(),
  z.object({ ...bounds, kind: z.literal("text"), text: z.string().trim().min(1).max(100) }).strict(),
])).max(MAX_DESIGN_ARROWS);

export const designEmoji = ["👍", "❤️", "🎉", "👀"] as const;
export type DesignEmoji = typeof designEmoji[number];

/** Match only an unchanged attachment or one unambiguous screen name. */
export function replacementFor<T extends { id: string; filename: string }>(old: T, designs: T[]) {
  const same = designs.find(d => d.id === old.id);
  if (same) return same;
  const title = (d: T) => d.filename.replace(/\.[^.]+$/, "").trim().toLowerCase();
  const matches = designs.filter(d => title(d) === title(old));
  return matches.length === 1 ? matches[0] : undefined;
}

export function designDiscussions<T extends { id: string; design?: { version: number; attachmentId: string } }>(notes: T[]) {
  const groups = new Map<string, T[]>();
  for (const note of notes) {
    const key = note.design ? note.design.version + ":" + note.design.attachmentId : "note:" + note.id;
    const group = groups.get(key);
    if (group) group.push(note);
    else groups.set(key, [note]);
  }
  return [...groups.values()];
}

export const designFeedback = z.object({
  attachmentId: z.string().min(1).max(191),
  version: z.number().int().positive(),
  arrows: designArrows,
}).strict();

export type DesignFeedback = z.infer<typeof designFeedback>;
export type DesignArrow = DesignFeedback["arrows"][number];

/** A shared descriptive prefix opts screenshots into one screen. Ordinary files stay separate. */
export function screenGroups<T extends { id: string; filename: string }>(designs: T[]) {
  const groups = new Map<string, { label: string; items: T[] }>();
  for (const design of designs) {
    const title = design.filename.replace(/\.[^.]+$/, "");
    const parts = title.match(/^(.+?) -- (.+)$/);
    const label = parts?.[1].trim() || title;
    const key = parts ? "screen:" + label : "image:" + design.id;
    const group = groups.get(key) ?? { label, items: [] };
    group.items.push(design);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Canonical screen order lets reviewers vote from different steps of the same flow. */
export function designSelection(designs: { id: string; filename: string }[], choices: string[]) {
  const screens = screenGroups(designs).filter(group => group.items.length > 1);
  if (screens.length !== choices.length) return null;
  const ids: string[] = [];
  for (const screen of screens) {
    const match = screen.items.find(item => choices.includes(item.id));
    if (!match) return null;
    ids.push(match.id);
  }
  return ids;
}
