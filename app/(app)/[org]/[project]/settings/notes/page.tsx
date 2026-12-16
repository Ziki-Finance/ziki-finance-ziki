import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project-route";
import { settingsPath } from "@/lib/project-paths";
import { ProjectGuidanceForm } from "../_parts/settings-form";
import { SETTINGS_CARD, settingsAccess } from "../_parts/settings-project";
import { humanNotesActor, listNoteComments } from "@/lib/project-notes";
import { effectiveProjectNoteSections } from "@/lib/layered-notes";
import { LayeredSections } from "./layered-sections";
import { NoteCommentsList, type NoteCommentItemData } from "./note-comments";

export const metadata = { title: "Project notes" };
/**
 * Project notes inherit organisation sections and allow per-section project overrides.
 */
export default async function NotesPage({
  params: routeParams,
  searchParams,
}: {
  params: Promise<{ org: string; project: string }>;
  searchParams: Promise<{ cursor?: string; history?: string }>;
}) {
  const { org, project: slugParam } = await routeParams;
  const { user, organisationId, project: current, isOrgMember, isProjectMember } = await requireProject(org, slugParam);
  if (!isOrgMember && !isProjectMember && user.role !== "super_admin") notFound();
  const projectId = current.id;
  const slug = current.ref;
  const params = await searchParams;
  const { admin } = await settingsAccess(org, slugParam);
  const actor = await humanNotesActor(user, organisationId, projectId);
  const [project, sections, comments] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, slug: true, goal: true } }),
    effectiveProjectNoteSections(projectId, organisationId),
    listNoteComments(actor, new URLSearchParams(params.cursor ? { cursor: params.cursor } : {})),
  ]);
  const pageHref = (cursor: string) => {
    const next = new URLSearchParams({ cursor });
    return `${settingsPath(slug, "notes")}?${next}`;
  };

  const formattedComments: NoteCommentItemData[] = comments.items.map((comment) => ({
    id: comment.id,
    authorName: comment.authorName,
    agentId: comment.agentId,
    createdAt: comment.createdAt.toISOString(),
    body: comment.body,
    upvotes: comment.upvotes,
    downvotes: comment.downvotes,
    myVote: comment.myVote === 1 ? 1 : comment.myVote === -1 ? -1 : 0,
    replies: comment.replies.map((reply) => ({
      id: reply.id,
      authorName: reply.authorName,
      agentId: reply.agentId,
      createdAt: reply.createdAt.toISOString(),
      body: reply.body,
      upvotes: reply.upvotes,
      downvotes: reply.downvotes,
      myVote: reply.myVote === 1 ? 1 : reply.myVote === -1 ? -1 : 0,
    })),
  }));

  return (
    <div className="w-full space-y-5">
      {admin ? (
        <section className={SETTINGS_CARD}>
          <div className="flex flex-col gap-1">
            <h2 className="m-0 text-lg font-bold text-zk-text">Guidance for agents</h2>
            <span className="text-[13px] text-zk-muted">What agents read before they work here: the project&apos;s brief. What needs a person&apos;s review is under Workflow.</span>
          </div>
          <ProjectGuidanceForm project={project} />
        </section>
      ) : null}
      {admin && project.goal?.trim() ? <section className={SETTINGS_CARD}><h2 className="m-0 text-base font-bold text-zk-text">Project brief</h2><p className="m-0 mt-1 text-sm text-zk-text2">{project.goal}</p><p className="m-0 mt-2 text-xs text-zk-muted">The brief remains project-specific and is shown to agents alongside these notes.</p></section> : null}
      <LayeredSections projectId={projectId} sections={sections} canEdit={actor.canEdit} />
      <NoteCommentsList
        projectId={projectId}
        comments={formattedComments}
        nextCursorHref={comments.nextCursor ? pageHref(comments.nextCursor) : undefined}
        resetCursorHref={params.cursor ? settingsPath(slug, "notes") : undefined}
      />
    </div>
  );
}
