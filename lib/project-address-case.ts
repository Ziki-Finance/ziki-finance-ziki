import type { PrismaClient } from "@prisma/client";
import { projectPath, projectRef } from "@/lib/project-paths";

type ProjectLookupDb = Pick<PrismaClient, "project">;

/**
 * A project address typed or linked with capitals, `/ZIKI/WEB` (#1644): slugs are always lower case, so the
 * exact lookup finds nothing and the address is a dead end. This finds a public, unarchived project in an
 * unarchived organisation with the same slugs in any case, and returns its own address to redirect to.
 * Only public projects match, so a private project's address stays a 404 and says nothing about it.
 * An address already in lower case needs no lookup and gets null.
 */
export async function lowerCaseProjectAddress(db: ProjectLookupDb, orgSlug: string, projectSlug: string): Promise<string | null> {
  if (orgSlug === orgSlug.toLowerCase() && projectSlug === projectSlug.toLowerCase()) return null;
  const project = await db.project.findFirst({
    where: {
      slug: { equals: projectSlug, mode: "insensitive" },
      visibility: "public",
      archivedAt: null,
      organisation: { slug: { equals: orgSlug, mode: "insensitive" }, archivedAt: null },
    },
    select: { slug: true, organisation: { select: { slug: true } } },
  });
  return project ? projectPath(projectRef(project.organisation.slug, project.slug)) : null;
}
