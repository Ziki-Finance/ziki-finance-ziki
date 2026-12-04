import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project-route";
import { settingsPath } from "@/lib/project-paths";
import { ProjectGuidanceForm } from "../_parts/settings-form";
import { organisationWorkflowGates } from "@/lib/workflow";
import { effectiveHumanApprovalGuidelines } from "@/lib/human-approval-defaults";
import { SETTINGS_CARD, settingsAccess } from "../_parts/settings-project";
import { humanNotesActor, readProjectNotes, listNoteComments, listNoteRevisions } from "@/lib/project-notes";
import { NotesDocument } from "./notes-document";
import { AddNoteButton, NoteCommentsList, type NoteCommentItemData } from "./note-comments";

export const metadata = { title: "Project notes" };
/**
 * Settings › Project notes (#project-settings): the brief and approval policy agents work from (admins edit them), the
 * project's shared notes, and the notes agents and people add.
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
  const [project, result, comments, revisions, organisationGates] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, slug: true, goal: true, humanApprovalGuidelines: true } }),
    readProjectNotes(actor),
    listNoteComments(actor, new URLSearchParams(params.cursor ? { cursor: params.cursor } : {})),
    listNoteRevisions(actor, new URLSearchParams({ limit: "10", ...(params.history ? { cursor: params.history } : {}) })),
    // #workflow-gates: an empty guidelines box follows the organisation's.
    organisationWorkflowGates(organisationId),
  ]);
  const pageHref = (key: "cursor" | "history", cursor: string) => {
    const next = new URLSearchParams({ ...(params.cursor ? { cursor: params.cursor } : {}), ...(params.history ? { history: params.history } : {}), [key]: cursor });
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
            <span className="text-[13px] text-zk-muted">What agents read before they work here: the project&apos;s brief, and what they must ask a person about.</span>
          </div>
          <ProjectGuidanceForm project={project} inheritedHumanApprovalGuidelines={effectiveHumanApprovalGuidelines(null, organisationGates.guidelines)} />
        </section>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <AddNoteButton />
      </div>
      <NotesDocument
        key={projectId}
        projectId={projectId}
        canEdit={result.canEdit}
        notes={result.notes ? { ...result.notes, updatedAt: result.notes.updatedAt.toISOString() } : null}
        revisions={revisions.items.map((revision) => ({ ...revision, createdAt: revision.createdAt.toISOString() }))}
        historyLink={revisions.nextCursor ? pageHref("history", revisions.nextCursor) : undefined}
      />
      <NoteCommentsList
        projectId={projectId}
        comments={formattedComments}
        nextCursorHref={comments.nextCursor ? pageHref("cursor", comments.nextCursor) : undefined}
        resetCursorHref={params.cursor || params.history ? settingsPath(slug, "notes") : undefined}
      />
    </div>
  );
}
