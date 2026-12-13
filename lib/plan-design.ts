import { z } from "zod";

export const MAX_DESIGN_ARROWS = 12;
const coordinate = z.number().min(0).max(1);
export const designArrows = z.array(z.object({
  x1: coordinate, y1: coordinate, x2: coordinate, y2: coordinate,
}).strict().refine(a => a.x1 !== a.x2 || a.y1 !== a.y2)).max(MAX_DESIGN_ARROWS);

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
