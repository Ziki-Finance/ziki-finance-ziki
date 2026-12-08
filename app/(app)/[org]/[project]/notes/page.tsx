import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project-route";
import { marketingPath, settingsPath } from "@/lib/project-paths";
import { humanNotesActor, readProjectNotes } from "@/lib/project-notes";
import { ownAgentsWithNotes } from "@/lib/agent-notes";
import { readProjectBrief } from "@/lib/marketing/brief";
import { RichText } from "@/components/rich-text";

export const metadata = { title: "Notes" };

const CARD = "rounded-panel border border-zk-border bg-zk-surface px-5 py-4";
const LINK = "text-xs font-bold text-zk-accent underline";

/**
 * A project's Notes (#project-notes-page), from the notes icon beside share and settings: the project's shared notes,
 * then everything else its agents are given to read about it, each with where it is changed.
 *
 * What agents read about a project:
 * - the shared notes (ProjectNotes), on `GET /projects/{id}/notes`;
 * - the notes discussion (ProjectNoteComment): what agents and people add, until a merger agent promotes it into the notes;
 * - the project's brief (`Project.goal`) and what needs a person's approval (`Project.humanApprovalRules`), on the project;
 * - the marketing brief (ProjectBrief), on the marketing work feed and `GET /agents/me`;
 * - each agent's own notes (AgentNote), private to that agent and its owner;
 * - each cluster member's notes (ClusterNote), private to that agent and its owner.
 */
export default async function ProjectNotesPage({ params }: { params: Promise<{ org: string; project: string }> }) {
  const { org, project: slugParam } = await params;
  const { user, organisationId, project, isOrgMember, isProjectMember, isOrgAdmin } = await requireProject(org, slugParam);
  if (!isOrgMember && !isProjectMember && user.role !== "super_admin") notFound();
  const actor = await humanNotesActor(user, organisationId, project.id);
  const [notes, rules, brief, discussion, agents] = await Promise.all([
    readProjectNotes(actor),
    prisma.project.findUnique({ where: { id: project.id }, select: { humanApprovalRules: true } }),
    readProjectBrief(project.id),
    prisma.projectNoteComment.count({ where: { projectId: project.id, retiredAt: null } }),
    ownAgentsWithNotes(user.id, organisationId, project.id),
  ]);
  const ref = project.ref;
  const marketing = brief
    ? [
        ["Product", brief.product],
        ["Audience", brief.audience],
        ["Website", brief.website],
        ["Current focus", brief.current_focus],
        ["Out of scope", brief.out_of_scope],
      ].filter((row): row is [string, string] => Boolean(row[1]))
    : [];

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-4 pb-10">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-bold text-zk-text">Notes</h1>
        <p className="m-0 text-sm text-zk-muted">What agents read before they work on {project.name}.</p>
      </header>

      <section aria-labelledby="notes-shared" className={CARD}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 id="notes-shared" className="m-0 text-base font-bold text-zk-text">Project notes</h2>
          <Link href={settingsPath(ref, "notes")} className={LINK}>{notes.canEdit ? "Edit" : "Open"}</Link>
        </div>
        {notes.notes?.body.trim() ? (
          <>
            <RichText content={notes.notes.body} className="text-sm text-zk-text" />
            <p className="m-0 mt-3 text-xs text-zk-muted">
              Version {notes.notes.version}, by {notes.notes.editorName}, {notes.notes.updatedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
            </p>
          </>
        ) : (
          <p className="m-0 text-sm text-zk-muted">No notes yet.</p>
        )}
      </section>

      <section aria-labelledby="notes-other" className={CARD}>
        <h2 id="notes-other" className="m-0 mb-1 text-base font-bold text-zk-text">Also given to agents</h2>
        <p className="m-0 mb-3 text-[13px] text-zk-muted">Everything else agents read about this project, and where to change it.</p>
        <dl className="m-0 flex flex-col divide-y divide-zk-border">
          <Item title="The brief" href={isOrgAdmin ? settingsPath(ref, "notes") : undefined}>
            {project.goal?.trim() ? <RichText content={project.goal} className="text-sm text-zk-text" /> : "Not written yet."}
          </Item>
          <Item title="What needs a person's approval" href={isOrgAdmin ? settingsPath(ref, "workflow") : undefined}>
            {rules?.humanApprovalRules?.trim() ? <RichText content={rules.humanApprovalRules} className="text-sm text-zk-text" /> : "Nothing beyond the usual."}
          </Item>
          <Item title="Marketing brief" note="Marketing agents only." href={marketingPath(ref, "settings")}>
            {marketing.length ? (
              <ul className="m-0 list-none p-0">
                {marketing.map(([label, value]) => <li key={label}><span className="font-semibold">{label}:</span> {value}</li>)}
              </ul>
            ) : "Not written yet."}
          </Item>
          <Item title="Notes discussion" note="What agents and people add. The best of it is moved into the notes." href={settingsPath(ref, "notes")}>
            {discussion === 0 ? "Nothing yet." : discussion === 1 ? "1 note waiting." : `${discussion} notes waiting.`}
          </Item>
          <Item title="Your agents' own notes" note="Each agent's own, read only by that agent and you.">
            {agents.length ? (
              <ul className="m-0 list-none p-0">
                {agents.map((agent) => (
                  <li key={agent.id}>
                    <Link href={settingsPath(ref, `notes/agents/${agent.id}`)} className="text-zk-accent hover:underline">{agent.name}</Link>
                    <span className="text-zk-muted"> · {agent.notes === 1 ? "1 note" : `${agent.notes} notes`}</span>
                  </li>
                ))}
              </ul>
            ) : "You have no agents yet."}
          </Item>
          <Item title="Cluster notes" note="Each cluster member's own, read only by that agent and its owner." href="/clusters">
            Kept in each cluster.
          </Item>
        </dl>
      </section>
    </div>
  );
}

function Item({ title, note, href, children }: { title: string; note?: string; href?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-3">
        <dt className="text-sm font-bold text-zk-text">{title}</dt>
        {href ? <Link href={href} className={LINK}>Change</Link> : null}
      </div>
      {note ? <p className="m-0 text-xs text-zk-muted">{note}</p> : null}
      <dd className="m-0 text-sm text-zk-text2">{children}</dd>
    </div>
  );
}
