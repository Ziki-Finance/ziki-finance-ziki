import { unstable_cache } from "next/cache";
import { TAGS } from "@/lib/cache-tags";
import { PRODUCT_TRACK } from "@/lib/marketing/track";
import { prisma } from "@/lib/prisma";
import { personUnreadCount } from "@/lib/messages";
import { FALLBACK_TYPE_NAME, ensureDefaultIssueTypes } from "@/lib/issue-types";

/**
 * Cached reads for data that changes only through an admin action (#297, #317).
 *
 * Issue types were queried on every render of the issues list, the issue
 * page and the report form. They are cached here under a tag and expired by
 * the admin actions that change them, so an edit shows up on the very next
 * request.
 *
 * What's cached is data that's identical for everyone. The Messages badge is
 * read fresh: an agent can write at any moment through the API.
 *
 * `revalidate` is a backstop, not the mechanism: it bounds how stale an
 * entry can get if something writes these tables outside the actions here
 * (a seed, a manual SQL fix), and on a self-hosted deployment with several
 * instances, where each instance keeps its own cache.
 */

export { TAGS, expireTag, expireUnreadCounts } from "@/lib/cache-tags";

const LOOKUP_TTL_SECONDS = 300;

export type IssueTypeLookup = {
  id: string;
  name: string;
  description: string | null;
  template: string | null;
  isActive: boolean;
  /** The security type (#category-access): shown with a padlock. */
  security: boolean;
};

/**
 * True when Postgres is behind the migration that added this column.
 * A printed query that merely mentions the name does not count: Prisma
 * includes the SQL in unrelated errors.
 */
function missingColumn(error: unknown, column: string): boolean {
  const message = error instanceof Error ? error.message : "";
  const metaColumn =
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2022" &&
    "meta" in error &&
    typeof (error as { meta?: { column?: unknown } }).meta?.column === "string"
      ? (error as { meta: { column: string } }).meta.column
      : "";
  const name = column.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(?:^|[\\w."]*\\.)?${name}$`, "i").test(metaColumn)) return true;
  return new RegExp(
    `column [\`'\"]?(?:[\\w."]+\\.)*${name}[\`'\"]?(?: of relation [\`'\"]?[\\w.]+[\`'\"]?)? does not exist`,
    "i",
  ).test(message);
}

async function readIssueTypes(organisationId: string): Promise<IssueTypeLookup[]> {
  try {
    return await prisma.issueType.findMany({
      where: { organisationId, ...PRODUCT_TRACK },
      select: { id: true, name: true, description: true, template: true, isActive: true, security: true },
      orderBy: { name: "asc" },
    });
  } catch (error) {
    // #307 added IssueType.template. A database that has not migrated yet
    // must still list types, or the report form is the only page that dies.
    if (!missingColumn(error, "template")) throw error;
    console.error("[lookups] IssueType.template is missing; reading types without it", error);
    const rows = await prisma.issueType.findMany({
      where: { organisationId, ...PRODUCT_TRACK },
      select: { id: true, name: true, description: true, isActive: true, security: true },
      orderBy: { name: "asc" },
    });
    return rows.map((row) => ({ ...row, template: null }));
  }
}

const cachedIssueTypes = unstable_cache(readIssueTypes, ["lookup", "issue-types", "v3"], {
  tags: [TAGS.issueTypes],
  revalidate: LOOKUP_TTL_SECONDS,
});

/** Every issue type in this organisation, active or not, by name. */
export async function getIssueTypes(organisationId?: string | null): Promise<IssueTypeLookup[]> {
  if (!organisationId) return [];
  // The organisation id is part of the cache key, so organisations don't share types.
  const types = await cachedIssueTypes(organisationId);
  // Every organisation has the category types (#category-access); an older one gets them the first time it is read.
  if (types.some((type) => type.name.toLowerCase() === FALLBACK_TYPE_NAME.toLowerCase())) return types;
  await ensureDefaultIssueTypes(organisationId);
  return readIssueTypes(organisationId);
}

/** The issue types a new report can use in this organisation. */
export async function getActiveIssueTypesCached(organisationId?: string | null): Promise<IssueTypeLookup[]> {
  return (await getIssueTypes(organisationId)).filter((t) => t.isActive);
}

/**
 * The Messages badge (#messages, #317): what the person's own agents wrote to
 * them since they last opened each thread. Ziki entries never count.
 */
export async function getUnreadCount(userId: string): Promise<number> {
  return personUnreadCount(userId);
}
