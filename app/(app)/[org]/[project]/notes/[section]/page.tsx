import { notFound } from "next/navigation";
import { requireProject } from "@/lib/project-route";
import { humanNotesActor } from "@/lib/project-notes";
import { noteSectionKey, readNoteSection } from "@/lib/note-sections";
import { SectionEntries, type EntryView } from "./section-entries";
import { RichText } from "@/components/rich-text";
import Link from "next/link";
import { settingsPath } from "@/lib/project-paths";

export const metadata = { title: "Notes" };

/** One notes section (#note-sections), such as Website Structure: its entries, oldest first, with their comments. */
export default async function NoteSectionPage({ params }: { params: Promise<{ org: string; project: string; section: string }> }) {
  const { org, project: slugParam, section: sectionParam } = await params;
  const key = noteSectionKey(decodeURIComponent(sectionParam));
  if (!key) notFound();
  const { user, organisationId, project } = await requireProject(org, slugParam);
  const actor = await humanNotesActor(user, organisationId, project.id);
  const { section, document, entries } = await readNoteSection(actor, key);
  const views: EntryView[] = entries.map((entry) => ({
    ...entry,
    createdAt: entry.createdAt.toISOString(),
    comments: entry.comments.map((comment) => ({ ...comment, createdAt: comment.createdAt.toISOString() })),
  }));
  return (
    <section aria-labelledby="section-name" className="rounded-panel border border-zk-border bg-zk-surface px-5 py-4">
      <h2 id="section-name" className="m-0 text-lg font-bold text-zk-text">{section.name}</h2>
      {section.description ? <p className="m-0 mt-1 text-[13px] text-zk-muted">{section.description}</p> : null}
      <p className="m-0 mt-1 text-xs text-zk-muted">
        {document?.source === "project" ? "Project-specific section overriding the organisation notes." : document ? "Inherited from organisation notes." : "No shared notes in this section yet."}
      </p>
      {document?.body ? <div className="mt-4 rounded-xl border border-zk-border bg-zk-bg p-4"><RichText content={document.body} className="text-sm text-zk-text" /></div> : null}
      {actor.canEdit ? <p className="m-0 mt-3 text-xs text-zk-muted">Owners and admins manage this section in <Link className="text-zk-accent underline" href={settingsPath(project.ref, "notes")}>Project settings · Notes</Link>.</p> : null}
      <SectionEntries projectId={project.id} sectionKey={section.key} entries={views} />
    </section>
  );
}
