import type { PrismaClient, Substatus } from "@prisma/client";

/**
 * Release notes (#872): what shipped in a project, built from its Live issues. Ziki doesn't know a tenant project's
 * version numbers, so each release is the week an issue went Live (its first move to a Live step), newest first, and
 * each entry says where it is now from the deployment reports agents file: On dev, On staging, On prod, or Published.
 * Work Live · Broken is left out until it is fixed.
 */

const SHIPPED: readonly Substatus[] = ["on_dev", "on_staging", "on_prod", "published", "force_merged"];

export const WHERE_LABELS: Partial<Record<Substatus, string>> = {
  on_dev: "On dev",
  on_staging: "On staging",
  on_prod: "On prod",
  published: "Published",
  force_merged: "Live",
};

export type ReleaseEntry = {
  id: string;
  number: number;
  title: string;
  typeName: string | null;
  substatus: Substatus;
  where: string;
  pullRequestUrl: string | null;
  liveAt: Date;
};

export type Release = { key: string; label: string; startsAt: Date; entries: ReleaseEntry[] };

/** The Monday (UTC) of the week `at` falls in. */
export function weekStart(at: Date): Date {
  const day = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const offset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - offset);
  return day;
}

/** Groups entries into weekly releases, newest first; entries in a release newest first. */
export function groupReleases(entries: ReleaseEntry[]): Release[] {
  const byWeek = new Map<string, Release>();
  for (const entry of entries) {
    const start = weekStart(entry.liveAt);
    const key = start.toISOString().slice(0, 10);
    const release = byWeek.get(key) ?? {
      key,
      label: `Week of ${start.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`,
      startsAt: start,
      entries: [],
    };
    release.entries.push(entry);
    byWeek.set(key, release);
  }
  return [...byWeek.values()]
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
    .map((release) => ({ ...release, entries: release.entries.sort((a, b) => b.liveAt.getTime() - a.liveAt.getTime()) }));
}

/** The project's Live issues as release notes, at most `limit` of the most recent. */
export async function loadReleases(db: PrismaClient, projectId: string, limit = 300): Promise<Release[]> {
  const issues = await db.bug.findMany({
    where: { projectId, isDeleted: false, status: "resolved", substatus: { in: [...SHIPPED] } },
    orderBy: [{ updatedAt: "desc" }],
    take: limit,
    select: { id: true, number: true, title: true, substatus: true, pullRequestUrl: true, updatedAt: true, type: { select: { name: true } } },
  });
  if (issues.length === 0) return [];
  // When each first went Live: its first move to a Live step.
  const moves = await db.bugActivity.findMany({
    where: { bugId: { in: issues.map((issue) => issue.id) }, type: "status_changed" },
    orderBy: { createdAt: "asc" },
    select: { bugId: true, createdAt: true, metadata: true },
  });
  const liveAt = new Map<string, Date>();
  for (const move of moves) {
    if (liveAt.has(move.bugId)) continue;
    const to = move.metadata && typeof move.metadata === "object" ? (move.metadata as { to?: unknown }).to : null;
    if (typeof to === "string" && (to === "resolved" || (SHIPPED as readonly string[]).includes(to))) liveAt.set(move.bugId, move.createdAt);
  }
  return groupReleases(
    issues.map((issue) => ({
      id: issue.id,
      number: issue.number,
      title: issue.title,
      typeName: issue.type?.name ?? null,
      substatus: issue.substatus,
      where: WHERE_LABELS[issue.substatus] ?? "Live",
      pullRequestUrl: issue.pullRequestUrl,
      liveAt: liveAt.get(issue.id) ?? issue.updatedAt,
    })),
  );
}
