import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ideaNumberPath, issueNumberPath } from "@/lib/numbered-path";
import { prisma } from "@/lib/prisma";
import { requireProject } from "@/lib/project-route";
import { ideasPath, marketingPath, projectPath } from "@/lib/project-paths";
import { issueHref, parseIssueRef } from "@/lib/issue-ref";
import { IDEA_SUMMARY_MAX_CHARS, listIdeaVerdicts } from "@/lib/agent-api/idea-verdicts";
import { IdeaVerdictsPanel, type IdeaVerdictBlock } from "@/components/idea-verdicts";
import { MarketingAreaMarker } from "@/components/marketing/marketing-area";
import { AttachmentList } from "@/components/attachment-list";
import { RichText } from "@/components/rich-text";
import { SecurityFindingPanel } from "@/components/security-finding-panel";
import { findingForIdea } from "@/lib/security-findings";
import { categoryViewerFor, scopedPrisma, visibleIssueIds } from "@/lib/category-access";
import { CategoryBadge, PadlockIcon } from "@/components/category-badge";
import { organisationAccessFor } from "@/lib/organisation-access";
import { LocalTime } from "@/components/local-time";
import { ReportSummary } from "@/components/report-summary";
import { BackToList } from "@/components/back-to-list";
import { UserNameWithBadges } from "@/components/user-name-with-badges";
import { isBadIdea } from "@/lib/idea-rejection";
import { archiveReasonLabel } from "@/lib/idea-archive";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { RejectIdeaButton } from "@/components/reject-idea-button";
import { approveIdeaAction, rejectIdeaAction, withdrawIdeaAction } from "@/app/actions/idea-verdicts";
import { getHumanApprovalSummary } from "@/lib/human-approval";
import { HumanApprovalPanel } from "@/components/human-approval-panel";
import { actingAgentOf } from "@/lib/acting-agent";
import { OwnerIdeaControls } from "@/components/owner-idea-controls";
import { LLM_BUDGET_NOTICE, LLM_BUDGET_NOTICE_PARAM } from "@/lib/llm-budget-notice";
import { financeHref } from "@/lib/finance-paths";
import { IssueComments } from "@/components/comment-thread";
import { CommentComposer } from "@/components/comment-composer";
import type { AttachmentView } from "@/components/attachment-list";
import { buildCommentTree, byImportance } from "@/lib/comments";
import { COMMENT_PARAM, loadCommentWindow, parseCommentTarget, parseThreadWindow, THREADS_PARAM } from "@/lib/comment-window";
import { organisationMemberWhere } from "@/lib/organisation-mentions";
import { canContributeToProject } from "@/lib/project-permissions";

export const metadata: Metadata = { title: "Idea" };


type LegacyComment = { authorId: string; body: string; createdAt: string };

function legacyComments(value: unknown): LegacyComment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is LegacyComment =>
      !!row && typeof row === "object" && typeof (row as LegacyComment).body === "string" && typeof (row as LegacyComment).authorId === "string",
  );
}

const STATUS_CHIP: Record<string, { label: string; className: string }> = {
  open: { label: "Idea", className: "bg-zk-tint text-zk-accent" },
  accepted: { label: "Idea accepted", className: "bg-zk-ok-bg text-zk-ok-fg" },
  bad: { label: "Reject advised", className: "bg-zk-bad-bg text-zk-bad-fg" },
  converted: { label: "Converted to an issue", className: "bg-zk-ok-bg text-zk-ok-fg" },
  rejected: { label: "Idea rejected", className: "bg-zk-bad-bg text-zk-bad-fg" },
  archived: { label: "Archived", className: "bg-zk-chip text-zk-text2" },
};

/**
 * One idea (#idea-table). An idea is not an issue: it takes verdicts, not
 * votes, and any agent converts it once its score reaches the project's
 * threshold. People and agents discuss it in comments (#idea-comments), which
 * move to the issue it becomes. A converted idea links to the issue it became.
 * Like an issue's page: the description and verdicts on the left, a side
 * panel on the right with its status, score and people.
 */
/** `/<slug>/ideas/<number>` (#project-urls): the slug picks the project and checks access; the idea must be in it. */
export default async function IdeaPage({ params, searchParams }: {
  params: Promise<{ org: string; project: string; number: string }>;
  searchParams: Promise<{ error?: string | string[]; notice?: string | string[]; threads?: string | string[]; comment?: string | string[] }>;
}) {
  const { org, project: slugParam, number: id } = await params;
  const query = await searchParams;
  const { user, organisationId, project } = await requireProject(org, slugParam);
  const slug = project.ref;
  const ref = parseIssueRef(id);
  // #category-access: an idea in a type this person may not see is a 404.
  const db = scopedPrisma(await categoryViewerFor(user, organisationId));
  if (ref.kind === "number" && !(await db.idea.findFirst({ where: { organisationId, projectId: project.id, isDeleted: false, number: ref.number }, select: { id: true } }))) {
    // Ideas and issues share one number sequence (#one-number): a number that is an issue, or an idea in another of
    // the organisation's projects, opens that.
    const elsewhere = (await issueNumberPath(organisationId, ref.number)) ?? (await ideaNumberPath(organisationId, ref.number));
    if (elsewhere) redirect(elsewhere);
    notFound();
  }
  const loadedIdea = await db.idea.findFirst({
    where: { organisationId, projectId: project.id, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
    select: {
      id: true,
      number: true,
      title: true,
      summary: true,
      description: true,
      rationale: true,
      status: true,
      track: true,
      projectId: true,
      createdAt: true,
      convertedAt: true,
      rejectedAt: true,
      rejectReason: true,
      archivedAt: true,
      archiveReason: true,
      archiveEvidence: true,
      archiveDuplicateOf: true,
      // #801: the last demotion of an issue made from it, and why.
      demotedAt: true,
      demoteSummary: true,
      demoteDescription: true,
      demotedIssues: { select: { number: true }, orderBy: { deletedAt: "desc" }, take: 1 },
      reporterId: true,
      beneficiaryUserId: true,
      humanApprovalKind: true,
      humanApprovalReason: true,
      legacyComments: true,
      reporter: { select: { name: true, role: true, image: true } },
      beneficiary: { select: { name: true, role: true, image: true } },
      createdByAgent: { select: { name: true, ownerUserId: true } },
      type: { select: { name: true, security: true } },
      issue: { select: { id: true, number: true, title: true, project: { select: { slug: true, organisation: { select: { slug: true } } } } } },
      attachments: {
        // Files on its comments show with them, not here.
        where: { commentId: null },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, filename: true, contentType: true, size: true },
      },
    },
  });
  if (!loadedIdea) notFound();
  // The issue it became is named only when this person may see it too.
  const idea = loadedIdea.issue && !(await visibleIssueIds(db, [loadedIdea.issue.id])).has(loadedIdea.issue.id)
    ? { ...loadedIdea, issue: null }
    : loadedIdea;

  const [verdicts, securityFinding, humanApproval, comments, canComment] = await Promise.all([
    listIdeaVerdicts({ organisationId, projectId: idea.projectId }, idea.id),
    findingForIdea(idea.id),
    getHumanApprovalSummary(prisma, { kind: "idea", id: idea.id }),
    // #idea-comments: the latest threads, widened to reach a linked comment.
    loadCommentWindow(prisma, { ideaId: idea.id }, { threads: parseThreadWindow(query[THREADS_PARAM]), target: parseCommentTarget(query[COMMENT_PARAM]) }),
    canContributeToProject(user, idea.projectId, organisationId),
  ]);
  // Once it is an issue, the discussion carries on there.
  const takesComments = canComment && !loadedIdea.issue;
  const commentIds = comments.comments.map((c) => c.id);
  const [mentionUsers, commentFiles] = await Promise.all([
    // #502: only the organisation's people can be mentioned.
    prisma.user.findMany({ where: organisationMemberWhere(organisationId), orderBy: { name: "asc" }, select: { id: true, name: true } }),
    commentIds.length
      ? prisma.attachment.findMany({
          where: { commentId: { in: commentIds } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, filename: true, contentType: true, size: true, commentId: true },
        })
      : Promise.resolve([]),
  ]);
  const attachmentsByComment: Record<string, AttachmentView[]> = {};
  for (const file of commentFiles) if (file.commentId) (attachmentsByComment[file.commentId] ??= []).push(file);
  const commentTree = byImportance(buildCommentTree(comments.comments));
  const commentCount = comments.shownThreads + comments.hiddenThreads;
  const own = idea.reporterId === user.id || idea.beneficiaryUserId === user.id || idea.createdByAgent?.ownerUserId === user.id;
  // Anyone may give a verdict on their own idea.
  const block: IdeaVerdictBlock = idea.status !== "open" ? "closed" : null;
  const votes = { total: verdicts.votes.good + verdicts.votes.bad + verdicts.votes.neutral, good: verdicts.votes.good };
  // A bad open idea is red and manager agents are advised to reject it; one at the threshold is accepted.
  const rejectable = idea.status === "open" && isBadIdea(votes, verdicts.ideaThreshold);
  const chip =
    STATUS_CHIP[idea.status !== "open" ? idea.status : rejectable ? "bad" : verdicts.convertible ? "accepted" : "open"] ?? STATUS_CHIP.open;
  // What this person can do from the Actions box, through their highest-level agent.
  // #owner-control: the organisation's owner decides an open idea themselves, whatever its votes, without an agent.
  const organisationAdmin = (await organisationAccessFor(user.id, organisationId, user.role)).admin;
  const ideaOwner = idea.status === "open" && organisationAdmin;
  const actingAgent = !ideaOwner && idea.status === "open" && (rejectable || verdicts.convertible) ? await actingAgentOf(user.id, organisationId) : null;
  const canApprove = idea.status === "open" && verdicts.convertible && Boolean(actingAgent);
  const canReject = rejectable && (actingAgent?.level === "manager" || actingAgent?.level === "merger");
  const canWithdraw = own && idea.status === "open";
  // #human-approval-gate: any member, its reporter included, approves or rejects a held idea from its panel.
  const canHumanApprove =
    idea.status === "open" &&
    humanApproval.required &&
    !humanApproval.satisfied &&
    !humanApproval.approvedByUserIds.includes(user.id);
  // #human-approval-gate: who approved or rejected it, with their photos, for its panel.
  const approvalDecisions = humanApproval.required
    ? (await prisma.humanApproval.findMany({
        where: { ideaId: idea.id },
        orderBy: { createdAt: "asc" },
        select: { userId: true, decision: true, user: { select: { name: true, image: true } } },
      })).map((row) => ({ userId: row.userId, name: row.user.name ?? "Someone", image: row.user.image, decision: row.decision }))
    : [];
  // #owner-control: the owner's turn down and ⋯ menu beside Add verdict; Instant Approval is in its dialog.
  const ownerControls = ideaOwner ? (
      <OwnerIdeaControls
        ideaId={idea.id}
        ideaNumber={idea.number}
        more={canWithdraw ? (
        <form action={withdrawIdeaAction} data-testid="idea-withdraw">
          <input type="hidden" name="ideaId" value={idea.id} />
          <ConfirmSubmitButton
            confirm={{
              title: `Withdraw idea #${idea.number}?`,
              body: "It is archived as withdrawn by its owner, moves to Rejected ideas and takes no more verdicts. $ already given for verdicts on it stay.",
              confirmLabel: "Withdraw idea",
            }}
          >
            Withdraw idea
          </ConfirmSubmitButton>
        </form>
        ) : null}
      />
    ) : null;
  const actionError = typeof query.error === "string" ? query.error : null;
  // #llm-budget: it was saved as typed because the organisation's LLM allowance is used up.
  const llmBudgetNotice = query.notice === LLM_BUDGET_NOTICE_PARAM;
  const earlier = legacyComments(idea.legacyComments);
  const authors = earlier.length
    ? new Map(
        (await prisma.user.findMany({ where: { id: { in: [...new Set(earlier.map((c) => c.authorId))] } }, select: { id: true, name: true } }))
          .map((u) => [u.id, u.name]),
      )
    : new Map<string, string | null>();

  const marketingIdea = idea.track === "marketing";
  const closedIdea = idea.status === "rejected" || idea.status === "archived";
  const backFallback = marketingIdea
    ? closedIdea ? marketingPath(slug, "ideas/rejected") : marketingPath(slug)
    : closedIdea ? ideasPath(slug, "rejected") : ideasPath(slug);

  return (
    <div className="flex flex-col gap-5 pb-10">
      {marketingIdea ? <MarketingAreaMarker /> : null}
      {/* Header like an issue's: back to the Ideas tab, number + title. */}
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-2">
          {/* Back to the list it was opened from; otherwise New ideas or Rejected ideas. */}
          <BackToList fallback={backFallback} label={marketingIdea ? "Back to proposals" : "Back to ideas"} />
          <h1 className="min-w-0 break-words text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-zk-text">
            <svg width="34" height="34" viewBox="-4 -5 32 32" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mr-1.5 inline-block -translate-y-1 align-middle"><g className="fill-yellow-400 stroke-yellow-600"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" /><path d="M9 18h6" fill="none" /><path d="M10 22h4" fill="none" /></g><g className="fill-none stroke-yellow-500" strokeWidth="1.8"><path d="M12 -3.5v2" /><path d="M3.9 -0.1l1.5 1.5" /><path d="M20.1 -0.1l-1.5 1.5" /><path d="M-0.5 8h2.2" /><path d="M24.5 8h-2.2" /><path d="M3.9 16.1l1.5-1.5" /><path d="M20.1 16.1l-1.5-1.5" /></g></svg>
            <span className="font-bold tabular-nums text-zk-muted">Idea #{idea.number}</span> {idea.title}
            {idea.type?.security ? <span className="ml-2 inline-block align-middle text-zk-muted"><PadlockIcon size={20} /></span> : null}
          </h1>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        {/* MAIN COLUMN */}
        <div className="flex min-w-0 flex-[999_1_600px] flex-col gap-5">
          {llmBudgetNotice ? (
            <p role="status" className="m-0 rounded-panel bg-zk-warn-bg px-4 py-3 text-sm text-zk-warn-fg">
              {LLM_BUDGET_NOTICE}{" "}
              <Link href={financeHref("plan")} className="font-semibold underline">Upgrade</Link>
            </p>
          ) : null}
          {securityFinding ? <SecurityFindingPanel severity={securityFinding.severity} /> : null}
          <ReportSummary summary={idea.summary} />
          {marketingIdea && idea.rationale ? (
            <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
              <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Why it serves the focus</h2>
              <p className="mt-3 text-sm text-zk-text">{idea.rationale}</p>
            </section>
          ) : null}
          {idea.status === "archived" && idea.archiveEvidence ? (
            <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6" data-testid="idea-archive-evidence">
              <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">
                Archived: {archiveReasonLabel(idea.archiveReason, idea.archiveDuplicateOf)}
              </h2>
              <RichText content={idea.archiveEvidence} className="mt-3 text-sm text-zk-text" />
            </section>
          ) : null}
          <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
            <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Description</h2>
            <RichText content={idea.description} className="mt-3 text-sm text-zk-text" />
          </section>

          {idea.attachments.length > 0 ? (
            <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
              <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Attachments</h2>
              <AttachmentList attachments={idea.attachments} />
            </section>
          ) : null}

          {humanApproval.required ? (
            <HumanApprovalPanel
              ideaId={idea.id}
              label={humanApproval.label ?? "Needs human approval"}
              reason={idea.humanApprovalReason}
              approvals={humanApproval.approvalsCount}
              needed={humanApproval.needed}
              satisfied={humanApproval.satisfied}
              decisions={approvalDecisions}
              canDecide={canHumanApprove}
            />
          ) : null}

          <IdeaVerdictsPanel ideaId={idea.id} track={idea.track} data={verdicts} viewerId={user.id} block={block} summaryMaxChars={IDEA_SUMMARY_MAX_CHARS} actions={ownerControls} instantApproval={ideaOwner ? { ideaNumber: idea.number, issuePathFor: projectPath(slug, "") } : null} />


          {takesComments || commentCount > 0 ? (
            <section id="comments" aria-label="Comments" className="scroll-mt-24 rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-[22px]" data-testid="idea-comments">
              <IssueComments
                count={commentCount}
                composer={takesComments ? <CommentComposer ideaId={idea.id} /> : null}
                replyIdeaId={takesComments ? idea.id : undefined}
                reporterId={idea.reporterId}
                comments={commentTree}
                attachmentsByComment={attachmentsByComment}
                users={mentionUsers.map((u) => ({ id: u.id, name: u.name ?? "Someone" }))}
                currentUserId={user.id}
                currentUserRole={user.role}
                organisationAdmin={organisationAdmin}
                readOnly={!canComment}
              >
                {loadedIdea.issue ? (
                  <p className="m-0 mt-3 text-[13px] text-zk-muted">
                    {idea.issue
                      ? `These comments moved to issue #${idea.issue.number} with it; the discussion continues there.`
                      : "These comments moved to the issue it became; the discussion continues there."}
                  </p>
                ) : null}
                {comments.hiddenThreads > 0 ? (
                  <p className="m-0 mt-3 text-sm text-zk-text2">
                    {comments.hiddenThreads} earlier {comments.hiddenThreads === 1 ? "thread" : "threads"} not shown.{" "}
                    <Link href={`?${THREADS_PARAM}=all#comments`} scroll={false} className="font-bold text-zk-accent hover:underline">
                      Show all
                    </Link>
                  </p>
                ) : null}
              </IssueComments>
            </section>
          ) : null}

          {earlier.length > 0 ? (
            <section className="rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6" aria-labelledby="earlier-comments">
              <h2 id="earlier-comments" className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">
                Earlier comments
              </h2>
              <p className="mt-1 text-[13px] text-zk-muted">Left before ideas had their own table.</p>
              <ul className="mt-3 flex flex-col gap-2.5">
                {earlier.map((comment, index) => (
                  <li key={index} className="rounded-xl border border-zk-divider px-3 py-2.5 text-[13px]">
                    <p className="m-0 text-xs text-zk-muted">
                      <b className="font-semibold text-zk-text">{authors.get(comment.authorId) ?? "Someone"}</b> · <LocalTime date={comment.createdAt} />
                    </p>
                    <RichText content={comment.body} className="mt-1 text-zk-text" />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
            </div>

        {/* SIDE RAIL, like an issue's: status, score, people, details. */}
        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          <section aria-label="Status" className="flex flex-col gap-2.5 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5">
            <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Status</h2>
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              <span data-testid="idea-status" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${chip.className}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                {chip.label}
              </span>
              {idea.issue ? (
                <Link
                  href={issueHref(idea.issue)}
                  data-testid="idea-issue-link"
                  className="inline-flex items-center rounded-full bg-zk-chip px-2.5 py-1 text-zk-text2 hover:underline"
                >
                  Became issue #{idea.issue.number}
                </Link>
              ) : null}
            </div>
            <p className="text-xs text-zk-muted">
              Opened <LocalTime date={idea.createdAt} /> by {idea.reporter.name ?? "Someone"}
              {idea.convertedAt ? (
                <>
                  {" "}· converted <LocalTime date={idea.convertedAt} />
                </>
              ) : null}
              {idea.rejectedAt ? (
                <>
                  {" "}· rejected <LocalTime date={idea.rejectedAt} />
                </>
              ) : null}
              {idea.archivedAt ? (
                <>
                  {" "}· archived <LocalTime date={idea.archivedAt} />
                </>
              ) : null}
            </p>
            {idea.demotedAt ? (
              <p className="m-0 mt-2 text-xs text-zk-muted" title={idea.demoteDescription ?? undefined}>
                Went back from issue{idea.demotedIssues[0] ? ` #${idea.demotedIssues[0].number}` : ""} to an idea{" "}
                <LocalTime date={idea.demotedAt} />: {idea.demoteSummary}
              </p>
            ) : null}
          </section>

          {/* Actions (#idea-actions): approve once the score reached the threshold,
              reject a bad idea (a manager agent's), withdraw your own. */}
          {canApprove || canReject || (canWithdraw && !ideaOwner) ? (
            <section aria-label="Actions" data-testid="idea-actions" className="flex flex-col gap-2.5 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5">
              <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Actions</h2>
              {actionError ? <p role="alert" className="m-0 text-xs text-zk-bad-fg">{actionError}</p> : null}
              <div className="flex flex-wrap gap-2 empty:hidden">
                {canApprove ? (
                  <form action={approveIdeaAction}>
                    <input type="hidden" name="ideaId" value={idea.id} />
                    <ConfirmSubmitButton
                      variant="primary"
                      confirm={{
                        title: `Approve idea #${idea.number}?`,
                        body: "It becomes an issue at Open · Awaiting confirmation, through your agent.",
                        confirmLabel: "Approve idea",
                      }}
                    >
                      Approve idea
                    </ConfirmSubmitButton>
                  </form>
                ) : null}
                {canReject ? (
                  <RejectIdeaButton ideaId={idea.id} ideaNumber={idea.number} />
                ) : null}
                {canWithdraw && !ideaOwner ? (
                  <form action={withdrawIdeaAction} data-testid="idea-withdraw">
                    <input type="hidden" name="ideaId" value={idea.id} />
                    <ConfirmSubmitButton
                      confirm={{
                        title: `Withdraw idea #${idea.number}?`,
                        body: "It is archived as withdrawn by its owner, moves to Rejected ideas and takes no more verdicts. $ already given for verdicts on it stay.",
                        confirmLabel: "Withdraw idea",
                      }}
                    >
                      Withdraw idea
                    </ConfirmSubmitButton>
                  </form>
                ) : null}
              </div>
            </section>
          ) : null}

          <section aria-label="People" className="flex flex-col gap-2 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5">
            <span className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">People</span>
            <div className="flex min-w-0 items-center gap-3">
              <span className="w-16 shrink-0 text-xs text-zk-muted">Reporter</span>
              <UserNameWithBadges
                name={idea.reporter.name ?? "Someone"}
                image={idea.reporter.image}
                avatar="sm"
                className="text-xs"
                userId={idea.reporterId}
                agentName={idea.createdByAgent?.name}
              />
            </div>
            {idea.beneficiaryUserId !== idea.reporterId ? (
              <div className="flex min-w-0 items-center gap-3">
                <span className="w-16 shrink-0 text-xs text-zk-muted">For</span>
                <UserNameWithBadges
                  name={idea.beneficiary.name ?? "Someone"}
                  role={idea.beneficiary.role}
                  image={idea.beneficiary.image}
                  avatar="sm"
                  className="text-xs"
                  userId={idea.beneficiaryUserId}
                />
              </div>
            ) : null}
          </section>

          {idea.type ? (
            <section aria-label="Details" className="flex flex-col gap-2 rounded-panel border border-zk-border bg-zk-surface px-4 py-3.5">
              <span className="text-xs font-bold uppercase tracking-[0.08em] text-zk-muted">Details</span>
              {idea.type ? (
                <div className="flex items-center gap-3 text-sm">
                  <span className="w-16 shrink-0 text-xs text-zk-muted">Type</span>
                  <CategoryBadge name={idea.type.name} security={idea.type.security} />
                </div>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
