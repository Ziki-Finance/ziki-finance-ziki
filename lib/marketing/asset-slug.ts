import type { Prisma } from "@prisma/client";

/**
 * #asset-slugs: a marketing asset's short name in addresses (/<org>/marketing/assets/about-us), unique in its
 * organisation. The migration that gave existing assets theirs (20270429000000_asset_slugs) follows the same rule.
 */
export const ASSET_SLUG_MAX = 40;

/** "About Us Page" → "about-us-page": lower case, words joined by dashes, at most 40 characters cut after a whole word. */
export function assetSlugBase(name: string): string {
  let base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (base.length > ASSET_SLUG_MAX) {
    const head = base.slice(0, ASSET_SLUG_MAX + 1);
    base = head.includes("-") ? head.replace(/-[^-]*$/, "") : base.slice(0, ASSET_SLUG_MAX);
  }
  base = base.replace(/^-+|-+$/g, "");
  return base || "asset";
}

/** A slug for a new asset that no other asset of the organisation has: the name's, else with -2, -3 ... */
export async function uniqueAssetSlug(db: Pick<Prisma.TransactionClient, "marketingAsset">, organisationId: string, name: string): Promise<string> {
  const base = assetSlugBase(name);
  const taken = new Set(
    (await db.marketingAsset.findMany({ where: { organisationId, slug: { startsWith: base } }, select: { slug: true } })).map((row) => row.slug),
  );
  let slug = base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

/** An asset by its address segment: its slug, or its id (links made before slugs). */
export function assetWhere(organisationId: string, ref: string): Prisma.MarketingAssetWhereInput {
  return { organisationId, OR: [{ slug: ref }, { id: ref }] };
}
