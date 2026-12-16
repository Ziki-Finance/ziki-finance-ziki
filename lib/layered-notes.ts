import { prisma } from "@/lib/prisma";
import { LAYERED_NOTE_SECTIONS, noteSection, noteSectionKey } from "@/lib/note-section-catalog";
export { LAYERED_NOTE_SECTIONS } from "@/lib/note-section-catalog";
import { IssueApiError } from "@/lib/agent-api/errors";

export function layeredSection(input: string) {
  const key = noteSectionKey(input);
  if (!key) throw new IssueApiError(400, "Use a section name with at least two letters.");
  const known = LAYERED_NOTE_SECTIONS.find((section) => section.key === key);
  return known ?? noteSection(key);
}

/** Organization sections followed by project overrides. Each override replaces its matching section only. */
export async function effectiveProjectNoteSections(projectId: string, organisationId: string) {
  const [organisationSections, projectSections] = await Promise.all([
    prisma.organisationNoteSection.findMany({ where: { organisationId }, orderBy: { section: "asc" } }),
    prisma.projectNoteSection.findMany({ where: { projectId }, orderBy: { section: "asc" } }),
  ]);
  const byKey = new Map<string, { section: string; name: string; body: string; source: "organisation" | "project" }>();
  for (const section of organisationSections) byKey.set(section.section, { section: section.section, name: section.name, body: section.body, source: "organisation" });
  for (const section of projectSections) byKey.set(section.section, { section: section.section, name: section.name, body: section.body, source: "project" });
  const names = new Map(LAYERED_NOTE_SECTIONS.map((section) => [section.key, section.name]));
  const keys = new Set([...byKey.keys(), ...LAYERED_NOTE_SECTIONS.map((section) => section.key)]);
  return [...keys].map((key) => byKey.get(key) ?? {
    section: key, name: names.get(key) ?? noteSection(key).name, body: "", source: "empty" as const,
  }).sort((a, b) => {
    const order = (key: string) => key === "website-structure" ? 0 : key === "overview" ? 1 : key === "build-and-testing" ? 2 : key === "checks-and-gating" ? 3 : 4;
    return order(a.section) - order(b.section) || a.name.localeCompare(b.name);
  });
}

