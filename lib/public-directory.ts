export type DirectoryProjectSummary = {
  id: string;
  slug: string;
  name: string;
  goal: string | null;
  isOpenForContributors: boolean;
  acceptsGuestIdeas: boolean;
  organisation: {
    name: string;
    slug: string;
  };
};

export type DirectoryAreaOption = {
  slug: string;
  label: string;
  count: number;
};

export const PRIMARY_DIRECTORY_AREAS: readonly DirectoryAreaOption[] = [
  { slug: "desktop", label: "Desktop", count: 0 },
  { slug: "web", label: "Web", count: 0 },
  { slug: "mobile", label: "Mobile", count: 0 },
];

export function normalizeAreaSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Whether a project is on a platform (Desktop, Web, Mobile): read from its address and name. */
export function matchesDirectoryArea(
  project: Pick<DirectoryProjectSummary, "slug" | "name">,
  areaParam?: string | null,
): boolean {
  const target = normalizeAreaSlug(areaParam ?? "");
  if (!target || target === "all") return true;

  const projectSlug = normalizeAreaSlug(project.slug);
  const projectName = normalizeAreaSlug(project.name);
  return (
    projectSlug === target ||
    projectName === target ||
    projectSlug.endsWith(`-${target}`) ||
    projectName.includes(target)
  );
}

export function buildDirectoryAreas(
  projects: readonly Pick<DirectoryProjectSummary, "slug" | "name">[],
): DirectoryAreaOption[] {
  return PRIMARY_DIRECTORY_AREAS.map((option) => ({
    ...option,
    count: projects.filter((project) => matchesDirectoryArea(project, option.slug)).length,
  }));
}

export function filterDirectoryProjects<T extends DirectoryProjectSummary>(
  projects: readonly T[],
  options: { area?: string | null; query?: string | null; openOnly?: boolean },
): T[] {
  const needle = (options.query ?? "").trim().toLowerCase();
  return projects.filter((project) => {
    if (options.openOnly && !project.isOpenForContributors) return false;
    if (!matchesDirectoryArea(project, options.area)) return false;
    if (!needle) return true;
    const haystack = [
      project.name,
      project.goal ?? "",
      project.organisation.name,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}
