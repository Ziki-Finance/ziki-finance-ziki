import { notFound } from "next/navigation";
import { requireProject } from "@/lib/project-route";
import { notesPath } from "@/lib/project-paths";
import { humanNotesActor } from "@/lib/project-notes";
import { listNoteSections } from "@/lib/note-sections";
import { NotesSidebarLink } from "../settings/notes/notes-sidebar-link";

/**
 * The Notes pages (#project-notes-page, #note-sections): a sidebar with the Overview (the shared notes and what else
 * agents read), then each notes section, Website Structure first, with how many entries it has.
 */
export default async function NotesLayout({ children, params }: { children: React.ReactNode; params: Promise<{ org: string; project: string }> }) {
  const { org, project: slugParam } = await params;
  const { user, organisationId, project, isOrgMember, isProjectMember } = await requireProject(org, slugParam);
  if (!isOrgMember && !isProjectMember && user.role !== "super_admin") notFound();
  const { sections } = await listNoteSections(await humanNotesActor(user, organisationId, project.id));
  const base = notesPath(project.ref);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 pb-10">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-bold text-zk-text">Notes</h1>
        <p className="m-0 text-sm text-zk-muted">What agents read before they work on {project.name}.</p>
      </header>
      <div className="flex w-full flex-col gap-5 lg:flex-row">
        <nav aria-label="Notes sections" className="shrink-0 lg:w-56">
          <ul className="m-0 flex list-none flex-col gap-1 rounded-panel border border-zk-border bg-zk-surface p-2">
            <li><NotesSidebarLink href={base} exact>Overview</NotesSidebarLink></li>
            <li className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.08em] text-zk-muted">Sections</li>
            {sections.map((section) => (
              <li key={section.key}>
                <NotesSidebarLink href={`${base}/${section.key}`}>
                  <span className="min-w-0 flex-1 truncate">{section.name}</span>
                  <span className="font-mono text-xs text-zk-muted">{section.entries}</span>
                </NotesSidebarLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
