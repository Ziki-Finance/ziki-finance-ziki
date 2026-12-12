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
