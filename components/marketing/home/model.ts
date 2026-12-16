import type { Status } from "@prisma/client";

/** One task or idea on an asset's page. */
export type HomeTaskItem = { id: string; title: string; href: string; label: string; agentName: string | null; updatedAt: Date; /** "#230", ideas as issues. */ ref: string; /** The asset it is on (#marketing-assets), or null. */ assetId: string | null; /** Its type. */ typeName: string | null };

/** One asset in the Marketing assets menu (#marketing-assets): a landing page, a video. */
export type MarketingAssetRow = {
  id: string;
  /** #asset-slugs: its short name in its page's address. */
  slug: string;
  name: string;
  /** Where it lives, when it has an address. */
  url: string | null;
  typeId: string;
  /** How good it is now, 0-100 (#asset-score); null until rated. */
  score: number | null;
  scoreNote: string | null;
  updatedAt: Date;
  /** When it was added: its short code (P-03) counts the type's assets in this order. */
  createdAt: Date;
  /** Tickets on it that are still open (not live, not closed), for its status. */
  openWork: number;
  /** #asset-folders: a folder of sub-assets, and the folder a sub-asset is in. */
  isFolder: boolean;
  parentId: string | null;
  /** #asset-completion: how complete it is, 0-100, as Ziki's LLM judged it; null until judged. */
  completion: number | null;
  completionNote: string | null;
};

/** The assets menu's contents: the active marketing task types, and every asset of theirs by name. */
export type MarketingAssets = { types: { id: string; name: string }[]; assets: MarketingAssetRow[]; videoGuidelines?: { value: string; canManage: boolean } };

/** Where work is, top to bottom: what needs a person first. Ideas sit between work that's open and work that's finished. */
export const HOME_GROUPS: readonly { key: Status | "ideas"; heading: string }[] = [
  { key: "done", heading: "Review needed" },
  { key: "in_progress", heading: "In progress" },
  { key: "open", heading: "Open" },
  { key: "ideas", heading: "Ideas" },
  { key: "resolved", heading: "Live" },
  { key: "closed", heading: "Closed" },
];

/** A group's progress (#asset-completion): the average completion of its assets (not folders), 0 for one not judged yet; null when it has none. */
export function averageCompletion(assets: { isFolder: boolean; completion: number | null }[]): number | null {
  const counted = assets.filter((asset) => !asset.isFolder);
  return counted.length ? Math.round(counted.reduce((sum, asset) => sum + (asset.completion ?? 0), 0) / counted.length) : null;
}

/** A group's quality (#asset-score): the average score of its assets (not folders), 0 for one not rated yet; null when it has none. */
export function averageQuality(assets: { isFolder: boolean; score: number | null }[]): number | null {
  const counted = assets.filter((asset) => !asset.isFolder);
  return counted.length ? Math.round(counted.reduce((sum, asset) => sum + (asset.score ?? 0), 0) / counted.length) : null;
}

/** A 0-100 score as people see it: out of 10, to one decimal place ("8.2", "7"). Scores are kept 0-100. */
export function outOfTen(score: number): string {
  return String(Math.round(score) / 10);
}
