import type { PillTone } from "@/lib/pill-tones";

/** The spreadsheet grid's header cells, body cells and solid pills, on an asset's page. */
export const HEAD = "h-9 border-b border-r border-zk-border px-3 text-left text-[12.5px] font-medium text-zk-text2 last:border-r-0";
export const CELL = "border-b border-r border-zk-divider px-3 py-2 align-middle last:border-r-0";
export const PILL = "inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-white";

/** Each group's colour, from the pills' tones. */
export const GROUP_TONE: Record<string, PillTone> = { done: "green", in_progress: "blue", open: "yellow", ideas: "purple", resolved: "cyan", closed: "grey" };
