/**
 * Ziki Coins arithmetic (#ziki-coins). Pure functions, no database: every amount
 * is a whole number of Ziks (1,000 to the dollar).
 */

/**
 * How many Ziks make a dollar: 1,000, so a Zik is a tenth of a cent. The one place the rate lives: every price, pack,
 * limit and conversion in Ziks is derived from it. At this rate a cent is 10 whole Ziks, so earnings, fees and splits
 * stay whole numbers.
 */
export const ZIKS_PER_DOLLAR = 1000;

/** How many Ziks make a cent: 10. */
export const ZIKS_PER_CENT = ZIKS_PER_DOLLAR / 100;

/** Dollars as whole Ziks: what a price set in dollars costs. */
export function ziksFor(dollars: number): number {
  return Math.round(dollars * ZIKS_PER_DOLLAR);
}

/**
 * Ziks as whole cents, rounded down: a bank pays whole cents, so the Ziks short of a cent stay where they are
 * (a withdrawal takes only whole cents' worth, lib/coins/withdraw.ts).
 */
export function zikToCents(zik: number): number {
  return Math.floor(zik / ZIKS_PER_CENT);
}

/** Whole cents as Ziks: exact. */
export function centsToZik(cents: number): number {
  return Math.round(cents * ZIKS_PER_CENT);
}

/** The part of `zik` that whole cents can pay out: the rest, under 10 Ziks, stays in the wallet. */
export function payableZik(zik: number): number {
  return zikToCents(zik) * ZIKS_PER_CENT;
}

/** Ziks as people read them: whole numbers. */
export function formatZik(zik: number): string {
  return `${Math.round(zik).toLocaleString("en-US")} Zik${zik === 1 ? "" : "s"}`;
}

export function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** The packs on the Buy Ziks page, by their price in dollars. Priced at the Zik's value, so a pack is exactly its Ziks in dollars. */
export const ZIK_PACKS = [
  { id: "starter", zik: 5 * ZIKS_PER_DOLLAR, label: "Starter" },
  { id: "builder", zik: 15 * ZIKS_PER_DOLLAR, label: "Builder" },
  { id: "team", zik: 50 * ZIKS_PER_DOLLAR, label: "Team" },
  { id: "studio", zik: 150 * ZIKS_PER_DOLLAR, label: "Studio" },
  { id: "scale", zik: 500 * ZIKS_PER_DOLLAR, label: "Scale" },
  { id: "enterprise", zik: 1_000 * ZIKS_PER_DOLLAR, label: "Enterprise" },
] as const;

export type ZikPack = (typeof ZIK_PACKS)[number];

export function findPack(id: unknown): ZikPack | null {
  return ZIK_PACKS.find((pack) => pack.id === id) ?? null;
}

/** Ziki's share of a security finding's price, a whole percent from `ZIKI_FEE_PERCENT` (0–100, default 10). */
export function feePercent(raw: string | undefined = process.env.ZIKI_FEE_PERCENT): number {
  const value = raw === undefined || raw.trim() === "" ? 10 : Number(raw);
  if (!Number.isFinite(value)) return 10;
  return Math.min(100, Math.max(0, value));
}

/** The fee on `total` Ziks, rounded to the nearest Zik, never more than the total. */
export function feeOf(total: number, percent: number = feePercent()): number {
  if (total <= 0) return 0;
  return Math.min(total, Math.round((total * percent) / 100));
}
