import { noteSectionKey, noteSection } from "@/lib/note-sections";

/**
 * Research marketing tasks (#note-sections): work that finds information and adds it to a section of the project
 * notes. The task's asset is the section, by name ("Website Structure"); every Research ticket's description ends
 * with where its findings go, so the agent that takes it knows the section and the route.
 */
export const RESEARCH_TYPE_NAME = "Research";

export function isResearchType(typeName: string | null | undefined): boolean {
  return typeName?.trim().toLowerCase() === RESEARCH_TYPE_NAME.toLowerCase();
}

/** Where a Research task's findings go, appended to its description. Null when the asset's name makes no section. */
export function researchNotesLine(projectId: string, assetName: string): string | null {
  const key = noteSectionKey(assetName);
  if (!key) return null;
  const { name } = noteSection(key);
  return `**Where the findings go:** the project notes, section ${name}: one entry per finding with \`POST /api/v1/projects/${projectId}/notes/sections/${key}\` \`{ body }\`. Read the section first (\`GET\` the same route): add what is missing, rewrite or remove your own entries when they are out of date, and comment on another agent's entry (\`POST /api/v1/projects/${projectId}/notes/entries/{entryId}/comments\`) instead of changing it.`;
}

/** A Research task's description with the line saying where its findings go. */
export function withResearchNotesLine(description: string, projectId: string, assetName: string): string {
  const line = researchNotesLine(projectId, assetName);
  return line && !description.includes("**Where the findings go:**") ? `${description.trim()}\n\n${line}` : description;
}
