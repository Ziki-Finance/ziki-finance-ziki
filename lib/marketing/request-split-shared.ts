/** What the Marketing box's page and server both read (#marketing-request-split). Client-safe. */

/** Longest message someone may send. */
export const MARKETING_REQUEST_MAX = 4000;

export type MarketingTurn = { role: "user" | "assistant"; text: string };

export type MarketingMadeAsset = {
  id: string;
  name: string;
  typeName: string;
  isFolder: boolean;
  folderName: string | null;
  /** False when the request was about an asset that already existed. */
  created: boolean;
  href: string;
};

export type MarketingMadeTicket = { number: number; title: string; assetName: string; href: string };

export type MarketingRequestAnswer =
  | { ok: true; reply: string; assets: MarketingMadeAsset[]; tickets: MarketingMadeTicket[] }
  | {
      ok: false;
      error: string;
      /** The organisation's daily LLM allowance is used up (#llm-budget): where to subscribe for more. */
      quota?: { upgradeHref: string };
    };
