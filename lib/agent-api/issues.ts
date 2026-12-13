import { familyVisibility, ticketFamily } from "@/lib/ticket-parents";
import { agentPlanBrief } from "@/lib/ticket-plan";
import { parseTrackFilter, trackFilter } from "@/lib/marketing/track";
import { isRemovedFromProject, REMOVED_FROM_PROJECT } from "@/lib/agents/agent-removal";
import { parsePullRequestUrl } from "@/lib/github/pull-request-url";
import { GUEST_BLOCKED_ACTIONS, GUEST_BLOCKED_MESSAGE } from "@/lib/agents/guest-access";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { AgentLevel, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { commentBodyHash, findCommentRepeat, missingCitedPaths, repeatMessage } from "@/lib/comment-quality";
import { PROJECT_REPOSITORIES_SELECT } from "@/lib/github/project-repositories";
import { agentErrorResponse, requireAgent, type AgentContext } from "@/lib/agents/require-agent";
import { requireLevel } from "@/lib/agents/levels";
import { audit } from "@/lib/agents/audit";
import { consumeAgentBudget, agentBudgetExceededResponse } from "@/lib/agents/rate-budget";
import { withAgentBudgetHeaders, type AgentBudgetQuota } from "@/lib/agents/rate-budget-headers";
import { commentSchema, statusSchema, substatusSchema, commentLabel } from "@/lib/validations/issue";
import { boundSearchTerm, escapeSearchQuery } from "@/lib/search";
import { currentHolds } from "@/lib/issue-holders";
import { refreshIssueClaims } from "@/lib/agent-api/claims";
import { eventStreamBus, ORGANISATION_WRITE } from "@/lib/events/stream-bus";
import { issueIdFor } from "@/lib/issue-ref";
import { cursorOrderBy, cursorWhere, decodeCursor, LIMIT_RANGE_ERROR, pageSize, toPage, type IssueCursor } from "@/lib/agent-api/create-policy";
import { commentedSummary, commentPreview } from "@/lib/activity-log";
import { extractMentionedUserIds, normalizeMentions } from "@/lib/mentions";
import { attachmentIdsInMarkdown, linkAttachments } from "@/lib/attachment-link";
import { MAX_ATTACHMENTS_PER_ITEM } from "@/lib/attachments";
import { publish } from "@/lib/agent-api/events";
import { STAGE_ENTRY_ROUTES, TYPED_COMMENT_MESSAGE } from "@/lib/stage-entry-route";
import { CommentPlacementError, placeComment, type CommentPlacement } from "@/lib/comment-placement";
import { logger } from "@/lib/logger";
import { invalidInputBody, IssueApiError } from "@/lib/agent-api/errors";
import { latestPullRequestReport, pullRequestStateView } from "@/lib/agent-api/pull-request-report";
import { agentAttachmentUrl } from "@/lib/agent-api/attachment-read";
import { queueAudio, startAudioAfterResponse } from "@/lib/jobs/audio";
import { entrySummary } from "@/lib/agent-api/entry-fields";
import { actionReason } from "@/lib/agent-api/action-reason";
import { agentAccess, canSeeWork } from "@/lib/category-access";
import { securitySelect, withSecurity, workTypeFilter } from "@/lib/agent-api/work-types";
import { searchWorkItems } from "@/lib/search-index";
import { checkPostForSecrets, stringsIn } from "@/lib/security/secret-guard";
import { findSecretsInFields } from "@/lib/security/secrets";
import { latestSendBack } from "@/lib/send-backs";
import { issueBlockers } from "@/lib/issue-blockers-server";
import { issueReopens } from "@/lib/reopen-work";
import { readTriage } from "@/lib/issue-triage";
import { lineComments } from "@/lib/line-comments";

export { IssueApiError };

const idSchema = z.string().trim().min(1).max(191);

/** #406: name the bad query parameter instead of returning a pathless Zod dump. */
function enumFilter<T extends string>(name: string, raw: string | null, allowed: readonly T[]): T | null {
  if (!raw) return null;
  if (!(allowed as readonly string[]).includes(raw)) {
    throw new IssueApiError(400, `${name} must be one of ${allowed.join(", ")}.`);
  }
  return raw as T;
}

/** Files uploaded with POST /api/v1/attachments, linked on save (#645). */
const attachmentIdsSchema = z.array(idSchema).max(MAX_ATTACHMENTS_PER_ITEM).optional();
// #730: an agent's comment leads with its point, in at most two sentences, then the full body.
export const agentCommentSchema = commentSchema.extend({ summary: entrySummary, label: commentLabel.optional(), reason: actionReason, projectId: idSchema.optional(), attachmentIds: attachmentIdsSchema }).strict();

type AgentCommentInput = Omit<z.infer<typeof agentCommentSchema>, "projectId">;

/**
 * Push protection for agents (#secret-protection): every string in a write's
 * JSON body is checked for credentials before the route sees it. A body with
 * one is answered 422 `secret_detected`, naming the field, line and kind (never
 * the secret), and nothing is saved. Other bodies, and unreadable JSON (the
 * route reports that itself), pass on unchanged.
 */
async function secretInRequest(request: NextRequest, agent: AgentContext, action: string, target: string | null): Promise<Response | null> {
  if (!["POST", "PUT", "PATCH"].includes(request.method)) return null;
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("json")) return null;
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return null;
  }
  const fields = stringsIn(body);
  // The common case reads no database at all: only a body with a secret in it
  // goes on to have its issue looked up, for the alert's link.
  if (findSecretsInFields(fields).length === 0) return null;
  const check = await checkPostForSecrets({
    organisationId: agent.organisationId,
    actor: { kind: "agent", agentId: agent.agentId, agentName: agent.name, ownerId: agent.ownerId },
    source: action,
    bugId: target ? await issueInOrganisation(target, agent.organisationId) : null,
    fields,
  });
  if (check.ok) return null;
  return secretDetectedResponse(check);
}

/** The 422 an agent gets when a write is stopped for a credential in it (#secret-protection). */
export function secretDetectedResponse(check: { message: string; secrets: unknown[] }): Response {
  return NextResponse.json(
    { error: check.message, code: "secret_detected", secrets: check.secrets },
    { status: 422 },
  );
}

/** The issue a route's target names, when it is an issue in this organisation; for linking an alert. */
async function issueInOrganisation(target: string, organisationId: string): Promise<string | null> {
  try {
    const id = await issueIdFor(prisma, target, organisationId);
    if (!id) return null;
    const bug = await prisma.bug.findFirst({ where: { id, organisationId }, select: { id: true } });
    return bug?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Authenticate before parsing input, charge the shared budget, and audit outcomes including denials.
 *
 * `level` is the agent class the route needs. `"read"` is a route any agent may
 * call that only reads, so it is charged to the read budget rather than write.
 */
/**
 * #1519: the project of the ticket an issue route names, found from its organisation-wide number or id, for
 * routes called without a projectId. Kept per request (by its search params), read by `issueProject`.
 */
const ticketProjects = new WeakMap<URLSearchParams, { projectId: string; slug: string }>();

/** The issue route's ticket reference (`/api/v1/issues/{ref}/...`), or null. */
function ticketRefIn(pathname: string): { ref: string } | null {
  const match = /^\/api\/v1\/issues\/([^/]+)/.exec(pathname);
  if (!match || match[1] === "counts" || match[1] === "llm-structured") return null;
  return { ref: match[1] };
}

async function rememberTicketProject(request: NextRequest, organisationId: string): Promise<{ typeId: string | null; reporterId: string } | null> {
  const route = ticketRefIn(request.nextUrl.pathname);
  if (!route) return null;
  // An old number aliased to a ticket (a converted idea's) names that ticket.
  const id = await issueIdFor(prisma, route.ref, organisationId);
  if (!id) return null;
  const select = { projectId: true, typeId: true, reporterId: true, project: { select: { slug: true } } } as const;
  const found = await prisma.bug.findFirst({ where: { id, organisationId, isDeleted: false }, select });
  if (found?.projectId) ticketProjects.set(request.nextUrl.searchParams, { projectId: found.projectId, slug: found.project?.slug ?? found.projectId });
  return found ?? null;
}

export async function agentIssueRequest(
  request: NextRequest, action: string, level: AgentLevel | "read", target: string | null,
  run: (agent: AgentContext) => Promise<Response>,
  // `write` charges a `"read"` route that changes data (#515) to the write budget.
  options: { budget?: "none" | "write" } = {},
): Promise<Response> {
  let agent: AgentContext | undefined;
  let response: Response | undefined;
  let quota: AgentBudgetQuota | undefined;
  try {
    agent = await requireAgent(request);
    requireLevel(agent, level === "read" ? "working" : level);
    // A lookup that fails only means the route needs its projectId, as before.
    const ticket = await rememberTicketProject(request, agent.organisationId).catch(() => null);
    // #category-access: a ticket in a type the agent may not see doesn't exist for it, on every route that names it.
    if (ticket && !canSeeWork((await agentAccess(agent)).viewer, ticket)) throw new IssueApiError(404, "Issue not found.");
    // On-call guests (12 Nov plan, D2): nothing that outlasts the stay.
    if (agent.guest && GUEST_BLOCKED_ACTIONS.has(action)) {
      throw new IssueApiError(403, GUEST_BLOCKED_MESSAGE, { error: "guest_not_allowed", message: GUEST_BLOCKED_MESSAGE });
    }
    if (agent.pausedAt && (action === "work.read" || level !== "read" || options.budget === "write")) {
      throw new IssueApiError(423, "This agent is paused by its owner.");
    }
    if (options.budget === "none") {
      // Retired or non-working routes must not spend the caller's budget (#554).
      response = await run(agent);
    } else {
      const budgetKind = level === "read" && options.budget !== "write" ? "read" : "write";
      const budget = await consumeAgentBudget(
        { id: agent.agentId, burst: agent.burst, burstUntil: agent.burstUntil ?? null },
        budgetKind,
      );
      quota = budget;
      // #secret-protection: a write carrying a credential is stopped before the route reads it.
      const stopped = budget.allowed && budgetKind === "write" ? await secretInRequest(request, agent, action, target) : null;
      response = !budget.allowed
        ? agentBudgetExceededResponse(budget.retryAfterSeconds, budget)
        : stopped ?? await run(agent);
    }
  } catch (error) {
    if (error instanceof IssueApiError) response = NextResponse.json(error.body ? { error: error.message, ...error.body } : { error: error.message }, { status: error.status });
    else if (error instanceof z.ZodError) response = NextResponse.json(invalidInputBody(error.issues), { status: 422 });
    else response = agentErrorResponse(error);
  } finally {
    if (agent) {
      // `request: true` marks the supplementary row so the audit page can hide
      // it by default: the domain audit already records successful writes (#575).
      const payload = { status: response?.status ?? 500, request: true as const };
      try {
        // Required domain audits commit inside the domain transaction. This
        // supplementary request log must not turn a committed write into a failure.
        await audit(agent, action, target, payload);
      } catch (error) {
        // Retain the failed record in server logs for investigation/recovery.
        logger.error("[agent-api] request audit failed", {
          organisationId: agent.organisationId, agentId: agent.agentId, action, target, payload,
        }, error);
      }
    }
  }
  // A committed agent write changes what the work feed lists. Say so now, so
  // the agent's next poll is fresh; the event broadcast follows a moment later.
  if (agent && response.status < 400 && (level !== "read" || options.budget === "write")) {
    eventStreamBus.emit(ORGANISATION_WRITE, agent.organisationId);
  }
  // #646/#596: every charged response — success, validation failure, or a
  // domain error thrown after the charge — reports the same quota.
  if (quota) response = withAgentBudgetHeaders(response, quota);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function issueJson(request: NextRequest): Promise<unknown> {
  try { return await request.json(); }
  catch { throw new IssueApiError(400, "Send a valid JSON body."); }
}

/** The 400 for an issue route called without a project. */
export const PROJECT_ID_REQUIRED =
  "projectId is required. Pass it as ?projectId= or in the JSON body. Your owner can copy it from Settings, under Agents.";

/** Every call names a project; a project id alone never grants access to its organisation. */
export async function issueProject(agent: AgentContext, params: URLSearchParams, bodyProjectId?: string) {
  const queryId = params.get("projectId");
  if (queryId && bodyProjectId && queryId !== bodyProjectId) throw new IssueApiError(400, "Conflicting projectId values.");
  // #1519: a ticket route needs no projectId; the ticket's own project is used.
  const ticket = ticketProjects.get(params);
  const given = queryId?.trim() || bodyProjectId?.trim();
  if (ticket && given && given !== ticket.projectId) {
    const message = `That ticket is in another project (${ticket.slug}, id ${ticket.projectId}). Send that projectId, or none.`;
    throw new IssueApiError(404, message, { error: "wrong_project", message, projectId: ticket.projectId, projectSlug: ticket.slug });
  }
  // #563: name the missing parameter instead of a raw validation dump.
  if (!given && !ticket) throw new IssueApiError(400, PROJECT_ID_REQUIRED);
  const projectId = idSchema.parse(given || ticket!.projectId);
  const project = await prisma.project.findFirst({ where: { id: projectId, organisationId: agent.organisationId }, select: { id: true } });
  if (!project) throw new IssueApiError(404, "Project not found.");
  // #agent-removal: unless an organisation admin removed the agent from this one.
  if (await isRemovedFromProject(agent.agentId, project.id)) throw new IssueApiError(403, REMOVED_FROM_PROJECT);
  // #user-agents: a key works in every project of its organisation, never another organisation's.
  return { organisationId: agent.organisationId, projectId: project.id };
}

type Scope = { organisationId: string; projectId: string };
export const issueSelect = {
  id: true, number: true, title: true, summary: true, description: true, status: true, substatus: true, track: true,
  // Marketing work: why it is worth doing (required on marketing tickets), and the revision rounds used so far (D4).
  rationale: true,
  revisionCount: true,
  // D6: the related product issue a marketing issue links to, or null.
  linkedIssue: { select: { id: true, number: true, title: true } },
  // #close-reasons: why, on what evidence and when a closed issue was closed.
  closeReason: true, closeEvidence: true, closedAt: true,
  // #786: what did the work of an issue closed as done elsewhere.
  doneByIssueId: true, doneByPullRequestUrl: true,
  typeId: true, reporterId: true, assigneeId: true, beneficiaryUserId: true,
  // #491: the assigned person's id and display name (never their email), or null.
  assignee: { select: { id: true, name: true } },
  // #marketing-assets: the marketing asset it is on, or null.
  assetId: true,
  createdByAgentId: true, projectId: true, createdAt: true, updatedAt: true, proofLinks: true,
  // #1573: its priority, 1 to 5 (null while nobody has voted), and how many votes made it (0 once triage set it).
  priority: true, priorityVoteCount: true,
  // Triage: how bad it is, its area, and when it was triaged (null on an Open ticket: triage pending).
  severity: true, domain: true, triagedAt: true,
  // #one-ticket: where it came from (`public` from the feedback form) and where review stands while it is Feedback.
  source: true, reviewApprovalsNeeded: true, vettedAt: true,
  // #544: whether a fix is linked, and at which commit. Without these a
  // reviewer cannot tell a linked fix from an unlinked one, and `proofLinks`
  // is misleading because it is free text set at create/edit, not the
  // linked pull request.
  pullRequestUrl: true,
  pullRequestHeadSha: true,
  // #live-confirmed: when someone confirmed the live work, and who (a person; a manager agent confirms for its owner).
  liveConfirmedAt: true, liveConfirmedById: true,
} satisfies Prisma.BugSelect;

/**
 * `?pullRequestUrl=` on the issue list (#787): the issues whose linked pull request is that one, however the link was
 * written (any case, with or without a trailing `/files`, `#…` or `?…`). Null without the parameter; 422 for an address
 * that isn't a GitHub pull request.
 */
export function pullRequestFilter(raw: string | null): Prisma.BugWhereInput | null {
  if (raw === null || !raw.trim()) return null;
  const ref = parsePullRequestUrl(raw.trim());
  if (!ref) {
    throw new IssueApiError(422, "pullRequestUrl must be a GitHub pull request address, such as https://github.com/acme/app/pull/12.", { error: "invalid_request", field: "pullRequestUrl" });
  }
  const canonical = `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`;
  return {
    OR: [
      { pullRequestUrl: { equals: canonical, mode: "insensitive" } },
      ...["/", "#", "?"].map((next) => ({ pullRequestUrl: { startsWith: `${canonical}${next}`, mode: "insensitive" as const } })),
    ],
  };
}

/** `db` is the asking agent's client (lib/category-access.ts): issues in a type it may not see are left out. */
export async function listAgentIssues(scope: Scope, params: URLSearchParams, db: PrismaClient = prisma) {
  const parsedTrack = parseTrackFilter(params.get("track"));
  if (!parsedTrack.ok) throw new IssueApiError(400, parsedTrack.message, { error: "invalid_request", field: "track" });
  const status = enumFilter("status", params.get("status"), statusSchema.options);
  const substatus = enumFilter("substatus", params.get("substatus"), substatusSchema.options);
  const assignee = params.get("assignee");
  let assigneeId: string | null | undefined;
  if (assignee) {
    if (assignee === "none") assigneeId = null;
    else {
      const parsed = idSchema.safeParse(assignee);
      if (!parsed.success) throw new IssueApiError(400, 'assignee must be "none" or a valid user id.');
      assigneeId = parsed.data;
    }
  }
  // #787: the issues linked to one pull request, to find what a merged pull request delivered.
  const pullRequest = pullRequestFilter(params.get("pullRequestUrl"));
  const cursorRaw = params.get("cursor");
  const cursor = decodeCursor(cursorRaw);
  if (cursorRaw !== null && !cursor) throw new IssueApiError(400, "Invalid cursor.");
  const limit = pageSize(params.get("limit"));
  if (limit === null) throw new IssueApiError(422, LIMIT_RANGE_ERROR);
  const q = params.get("q")?.trim();
  // #category-access: `?security=` and `?typeId=`, inside what the agent may see.
  const types = workTypeFilter(params);
  // Narrowing conditions go in one AND, so a filter never replaces another (or the cursor's OR).
  const narrowing: Prisma.BugWhereInput[] = [...(pullRequest ? [pullRequest] : []), ...((types?.AND ?? []) as Prisma.BugWhereInput[])];
  const baseFiltered: Prisma.BugWhereInput = {
    ...scope, ...trackFilter(parsedTrack.track), isDeleted: false,
    ...(status ? { status } : {}),
    ...(substatus ? { substatus } : {}),
    ...(assigneeId !== undefined ? { assigneeId } : {}),
    ...(narrowing.length ? { AND: narrowing } : {}),
  };
  // #460: same escaped, bounded title/description match the app list uses. AND keeps it apart from the cursor's OR.
  const search: Prisma.BugWhereInput = q
    ? { AND: [...narrowing, { OR: [
        { title: { contains: escapeSearchQuery(boundSearchTerm(q)), mode: "insensitive" } },
        { description: { contains: escapeSearchQuery(boundSearchTerm(q)), mode: "insensitive" } },
      ] }] }
    : {};
  let rows;
  if (q && boundSearchTerm(q).length >= 3) {
    try {
      const filters = [
        ...(status ? [`status:=${status}`] : []),
        ...(substatus ? [`substatus:=${substatus}`] : []),
        ...(assigneeId === null ? ["hasAssignee:=false"] : typeof assigneeId === "string" ? [`assigneeId:=${assigneeId}`] : []),
        // Typesense supports numeric ranges, not string range filters. Fetch
        // through the cursor timestamp, then apply the full (time, id) cursor
        // predicate in PostgreSQL before counting the page.
        ...(cursor ? [`createdAt:<=${cursor.createdAt.getTime()}`] : []),
      ];
      const batchSize = limit + 1;
      const ids: string[] = [];
      let page = 1;
      let found = 0;
      while (true) {
        const batch = await searchWorkItems({ query: boundSearchTerm(q), kind: "bug", organisationId: scope.organisationId, projectId: scope.projectId, track: parsedTrack.track, page, perPage: batchSize, sortBy: "createdAt:desc,sourceId:desc", queryBy: "title(infix:always),description(infix:always)", extraFilters: filters });
        found = batch.found;
        if (page === 1 && found === 0) throw new Error("Typesense returned no candidates; verifying with PostgreSQL.");
        ids.push(...batch.hits.map((hit) => hit.id));
        const currentRows = await db.bug.findMany({
          where: { ...baseFiltered, ...cursorWhere(cursor), id: { in: ids } },
          orderBy: cursorOrderBy(), take: limit + 1, select: issueListSelect,
        });
        const literalQuery = boundSearchTerm(q).toLocaleLowerCase();
        rows = currentRows.filter((row) => row.title.toLocaleLowerCase().includes(literalQuery) || row.description.toLocaleLowerCase().includes(literalQuery));
        if (rows.length > limit || page * batchSize >= found || batch.hits.length === 0) break;
        page += 1;
      }
      const sourceCount = await db.bug.count({ where: { ...baseFiltered, ...search, ...cursorWhere(cursor) } });
      if (rows.length < Math.min(limit + 1, sourceCount)) throw new Error("Typesense candidate page is incomplete; verifying with PostgreSQL.");
    } catch (error) {
      console.error("[agent-api/issues] Typesense search failed; using PostgreSQL", error);
      const where: Prisma.BugWhereInput = { ...baseFiltered, ...search, ...cursorWhere(cursor) };
      rows = await db.bug.findMany({ where, orderBy: cursorOrderBy(), take: limit + 1, select: issueListSelect });
    }
  } else {
    const where: Prisma.BugWhereInput = { ...baseFiltered, ...search, ...cursorWhere(cursor) };
    rows = await db.bug.findMany({ where, orderBy: cursorOrderBy(), take: limit + 1, select: issueListSelect });
  }
  // #category-access: each issue says whether it is security work, as its detail read does.
  return toPage(rows.map((row) => withSecurity(withPriorityVotes(row))), limit);
}

const issueListSelect = { ...issueSelect, ...securitySelect } satisfies Prisma.BugSelect;

/** #1573: the priority's vote count as `priorityVotes`. */
export function withPriorityVotes<T extends { priorityVoteCount: number }>(row: T): Omit<T, "priorityVoteCount"> & { priorityVotes: number } {
  const { priorityVoteCount, ...rest } = row;
  return { ...rest, priorityVotes: priorityVoteCount };
}

/** A comment's upvotes (#comment-votes) as `votes`, in place of Prisma's `_count`. */
export function withCommentVotes<T extends { _count?: { votes: number } }>(row: T): Omit<T, "_count"> & { votes: number } {
  const { _count, ...rest } = row;
  return { ...rest, votes: _count?.votes ?? 0 };
}

/**
 * `db` is the asking agent's client (`agentAccess`): the same one its lists read through, so an issue it can open is in
 * its lists and one it may not see is a 404 here.
 */
export async function readAgentIssue(scope: Scope, id: string, agent: AgentContext) {
  const { db, viewer } = await agentAccess(agent);
  // #457: the path may be the readable number (`123`, `ZE-123`) or the id.
  // #1627: an old number aliased to a ticket (a converted idea's) names that ticket.
  const resolved = await issueIdFor(db, id, scope.organisationId);
  const where = { ...scope, id: resolved ?? "", isDeleted: false };
  // #claims: a closed claim window or a clock past a milestone moves the issue, so catch them up before reading it.
  const found = await db.bug.findFirst({ where, select: { id: true } });
  if (!found) throw new IssueApiError(404, "Issue not found.");
  await refreshIssueClaims(found.id);
  const issue = await db.bug.findFirst({
    where,
    select: { ...issueSelect, ...securitySelect, jevResult: true, comments: {
      where: { deletedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
      select: { id: true, summary: true, body: true, reason: true, authorId: true, agentId: true, parentId: true, deliveryId: true, mergeReviewId: true, createdAt: true, editedAt: true, _count: { select: { votes: true } } },
    }, attachments: {
      // Deleted comments must never expose their recordings or transcripts.
      where: { OR: [{ commentId: null }, { comment: { deletedAt: null } }] },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, filename: true, contentType: true, size: true, commentId: true, createdAt: true, transcript: true, transcriptionStatus: true },
    }, rechecks: {
      // #853: what agents found re-checking it after related code changed, newest first.
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 20,
      select: { id: true, result: true, summary: true, description: true, commitSha: true, agentId: true, triggerBugId: true, trigger: { select: { number: true } }, updatedAt: true },
    }, _count: { select: { comments: { where: { deletedAt: null } } } } },
  });
  if (!issue) throw new IssueApiError(404, "Issue not found.");
  const { jevResult, ...details } = issue;
  const { designReview, plan } = await agentPlanBrief(issue.id, jevResult, issue.status);
  return {
    ...withSecurity(withPriorityVotes(details)),
    // #comment-votes: each comment carries its upvotes as `votes`.
    comments: (issue.comments ?? []).map(withCommentVotes),
    // #722: each file with the URL an agent reads it from, with its key.
    attachments: (issue.attachments ?? []).map((file) => ({ ...file, url: agentAttachmentUrl(file.id) })),
    // #claims: every live claim on it, newest first: the agents waiting in its claim window or holding it, each with
    // its clock (phase, windowEndsAt, warnAt, reopenAt, expireAt). Empty when nobody has it.
    claims: await currentHolds(issue.id),
    // #1713: the ticket's plan as it is now, approved or not, for the agent doing the work to follow; null without one.
    plan, designReview,
    // Its triage, with who did it and every try at reproducing it, newest first.
    triage: await readTriage(issue.id),
    // #1501: its place in its family: Feature or Epic (or null), the ticket it sits under, and the ones under it.
    ...(await agentFamilyBrief(issue.id, familyVisibility(scope.organisationId, viewer, agent.agentId))),
    // #live-confirmed: who confirmed the live work, or null.
    liveConfirmedBy: issue.liveConfirmedById
      ? await prisma.user.findUnique({ where: { id: issue.liveConfirmedById }, select: { id: true, name: true } })
      : null,
    // #pr-reports: the latest independent report on the linked pull request, with who filed it and its age, or null.
    pullRequestState: pullRequestStateView(await latestPullRequestReport(issue.id, issue.pullRequestUrl)),
    // #1621: the last time its delivered work was sent back: why (`reason`, `label`), what clears it, and the words of
    // whoever sent it back. Null when it never was.
    sendBack: await latestSendBack(prisma, issue.id),
    // #784: each time its delivered or Live work was reopened, with why, newest first.
    reopens: await issueReopens(prisma, issue.id),
    // #694: people's feedback on exact lines of its pull request that isn't resolved yet, with file, line and replies.
    lineComments: await lineComments(prisma, issue.id, { openOnly: true }),
    // #1629: what it waits on (any project of the organisation) and what waits on it. It can't be claimed while a
    // blocker is neither Live nor Closed.
    ...(await issueBlockers(issue.id)),
  };
}

/**
 * How many tickets sit in each status and substatus, in one project and track: the numbers the issue tabs show. Deleted ones are not counted.
 * `all` is every issue.
 */
export async function countAgentIssues(scope: Scope, params: URLSearchParams, db: PrismaClient = prisma) {
  const parsedTrack = parseTrackFilter(params.get("track"));
  if (!parsedTrack.ok) throw new IssueApiError(400, parsedTrack.message, { error: "invalid_request", field: "track" });
  // #category-access: `?security=` and `?typeId=` count only that work, inside what the agent may see.
  const selectedTrack = { ...trackFilter(parsedTrack.track), ...(workTypeFilter(params) ?? {}) };
  const [issueRows, substatusRows] = await Promise.all([
    db.bug.groupBy({ by: ["status"], where: { ...scope, ...selectedTrack, isDeleted: false }, _count: { _all: true } }),
    db.bug.groupBy({ by: ["substatus"], where: { ...scope, ...selectedTrack, isDeleted: false }, _count: { _all: true } }),
  ]);
  const issues = Object.fromEntries(statusSchema.options.map((status) => [status, 0])) as Record<(typeof statusSchema.options)[number], number>;
  for (const row of issueRows) issues[row.status] = row._count._all;
  const bySubstatus = Object.fromEntries(substatusSchema.options.map((substatus) => [substatus, 0])) as Record<(typeof substatusSchema.options)[number], number>;
  for (const row of substatusRows) bySubstatus[row.substatus] = row._count._all;
  return {
    projectId: scope.projectId,
    issues: { ...issues, all: Object.values(issues).reduce((sum, n) => sum + n, 0) },
    substatuses: bySubstatus,
  };
}

/** What a paged comment carries: the embedded read's fields plus who wrote it. */
const commentSelect = {
  id: true, summary: true, body: true, reason: true, authorId: true, agentId: true, parentId: true, deliveryId: true, mergeReviewId: true, createdAt: true, editedAt: true, missingPaths: true,
  author: { select: { id: true, name: true } },
  agent: { select: { id: true, name: true } },
  _count: { select: { votes: true } },
} satisfies Prisma.CommentSelect;

/** Comments strictly after `cursor` in the older-first paging order (#604). */
function commentsAfter(cursor: IssueCursor): Prisma.CommentWhereInput {
  return {
    OR: [
      { createdAt: { gt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { gt: cursor.id } },
    ],
  };
}

/**
 * Non-deleted comments on one issue, oldest first, so an agent can read a long
 * thread from the start (the issue read itself keeps returning the latest 100).
 * The cursor is the same shared (createdAt, id) one; `after` returns only newer
 * comments. The result follows the shared list shape: `{ items, nextCursor }`.
 */
export async function listAgentIssueComments(scope: Scope, issueRef: string, params: URLSearchParams) {
  const cursorRaw = params.get("after");
  const cursor = decodeCursor(cursorRaw);
  if (cursorRaw !== null && !cursor) throw new IssueApiError(400, "Invalid cursor.");
  const limit = pageSize(params.get("limit"));
  if (limit === null) throw new IssueApiError(422, LIMIT_RANGE_ERROR);
  // #entry-replies-only: comments have no type to filter by.
  if (params.has("type")) throw new IssueApiError(400, "comment_has_no_type", { message: TYPED_COMMENT_MESSAGE });

  // #457: the path may be the readable number (`123`, `ZE-123`) or the id.
  const id = await issueIdFor(prisma, issueRef, scope.organisationId);
  const issue = id ? await prisma.bug.findFirst({ where: { ...scope, id, isDeleted: false }, select: { id: true } }) : null;
  if (!issue) await throwIssueNotFound();
  const rows = await prisma.comment.findMany({
    where: {
      bugId: issue!.id,
      deletedAt: null,
      ...(cursor ? commentsAfter(cursor) : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
    select: commentSelect,
  });
  const page = toPage(rows, limit);
  return { ...page, items: page.items.map(withCommentVotes) };
}

export async function normalizeOrganisationMentions(db: Prisma.TransactionClient, organisationId: string, body: string) {
  const ids = extractMentionedUserIds(body);
  const users = ids.length ? await db.user.findMany({
    where: { id: { in: ids }, memberships: { some: { organisationId } } }, select: { id: true, name: true },
  }) : [];
  return normalizeMentions(body, new Map(users.map((user) => [user.id, user.name])));
}

/** The 404 for an issue comment route whose issue isn't there. */
async function throwIssueNotFound(): Promise<never> {
  throw new IssueApiError(404, "Issue not found.");
}


export async function commentOnAgentIssue(agent: AgentContext, request: NextRequest, issueRef: string) {
  const raw = await issueJson(request);
  // Comments have no type or metadata. Say why, instead of the bare
  // unknown-key error the strict schema would give.
  if (raw && typeof raw === "object" && !Array.isArray(raw) && ("type" in raw || "metadata" in raw)) {
    throw new IssueApiError(400, "comment_has_no_type", { message: TYPED_COMMENT_MESSAGE, entryRoutes: [...STAGE_ENTRY_ROUTES] });
  }
  const input = agentCommentSchema.parse(raw);
  const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
  return NextResponse.json({ comment: await postAgentComment(agent, scope, issueRef, input) }, { status: 201 });
}

/**
 * Posts an agent's comment by the rules every comment follows (place, repeats, cited files, attachments, events).
 * `also` writes what the comment stands for, in the same transaction: a reproduction result, for one.
 */
export async function postAgentComment(
  agent: AgentContext,
  scope: Scope,
  issueRef: string,
  input: Pick<AgentCommentInput, "summary" | "body"> & Partial<AgentCommentInput>,
  also?: (tx: Prisma.TransactionClient, comment: { id: string; bugId: string }) => Promise<void>,
) {
  const comment = await prisma.$transaction(async (tx) => {
    // #457: the path may be the readable number (`123`, `ZE-123`) or the id.
    const resolvedId = await issueIdFor(tx, issueRef, scope.organisationId);
    const found = resolvedId ? await tx.bug.findFirst({
      where: { ...scope, id: resolvedId, isDeleted: false },
      select: { id: true, title: true, reporterId: true, assigneeId: true, status: true, substatus: true, pullRequestUrl: true },
    }) : null;
    if (!found) return throwIssueNotFound();
    const bugId = found.id;
    let placement: CommentPlacement;
    try {
      placement = await placeComment(tx, found, input);
    } catch (error) {
      if (!(error instanceof CommentPlacementError)) throw error;
      throw new IssueApiError(error.status, error.message);
    }
    const body = await normalizeOrganisationMentions(tx, scope.organisationId, input.body);
    // #1509, #1670: the same author posting the same text (normalised, by its hash) on this ticket within a few days,
    // or on several other tickets within the hour, is a repeat, not a comment.
    const bodyHash = commentBodyHash(body);
    const repeat = await findCommentRepeat(tx, { authorId: agent.ownerId, agentId: agent.agentId, bugId, bodyHash });
    if (repeat) {
      const message = repeatMessage(repeat);
      throw new IssueApiError(409, message, repeat.kind === "same_ticket"
        ? { error: "duplicate_comment", message, commentId: repeat.commentId, postedAt: repeat.postedAt.toISOString() }
        : { error: "duplicate_comment", message, tickets: repeat.tickets });
    }
    // #1670: cited file paths the repository's latest known file list doesn't have are marked, not refused.
    const project = await tx.project.findUnique({ where: { id: scope.projectId }, select: { repoUrl: true, githubInstallationId: true, ...PROJECT_REPOSITORIES_SELECT } });
    const missingPaths = project ? await missingCitedPaths(tx, project, `${input.summary ?? ""}
${body}`) : [];
    const created = await tx.comment.create({
      data: {
        bugId,
        authorId: agent.ownerId,
        agentId: agent.agentId,
        summary: input.summary,
        label: input.label ?? null,
        body,
        reason: input.reason ?? null,
        deliveryId: placement.deliveryId,
        mergeReviewId: placement.mergeReviewId,
        parentId: placement.parentId,
        bodyHash,
        missingPaths,
      },
      select: {
        id: true,
        bugId: true,
        authorId: true,
        agentId: true,
        summary: true,
        label: true,
        body: true,
        reason: true,
        parentId: true,
        deliveryId: true,
        mergeReviewId: true,
        missingPaths: true,
        createdAt: true,
      },
    });
    const queued = await linkAgentAttachments(tx, agent, { requested: input.attachmentIds, text: body, bugId, commentId: created.id });
    await tx.bugActivity.create({ data: {
      bugId, actorId: agent.ownerId, type: "commented", summary: commentedSummary(body),
      metadata: { commentId: created.id, commentPreview: commentPreview(body) },
    } });
    await tx.bug.update({ where: { id: bugId }, data: { updatedAt: new Date() } });
    await audit(agent, "comment.created", created.id, { authorId: agent.ownerId }, { db: tx, bugId });
    await publish(tx, {
      organisationId: scope.organisationId,
      type: "comment.created",
      payload: { commentId: created.id, issueId: bugId, authorId: agent.ownerId },
      actorAgentId: agent.agentId,
      bugId,
    });
    await also?.(tx, { id: created.id, bugId });
    return { created, queued };
  });
  if (comment.queued) startAudioAfterResponse();
  return comment.created;
}

/**
 * Link uploads to an agent's new issue or comment (#645), the same way the web
 * forms do: only the owner's own uploads that aren't attached anywhere yet
 * can be claimed. Ids the agent named explicitly must all link, or the whole
 * write is refused (422), so an agent never silently loses its evidence.
 * Ids that only appear as /api/attachments/<id> links in the text are best
 * effort, as on the web.
 */
async function linkAgentAttachments(
  tx: Prisma.TransactionClient,
  agent: AgentContext,
  input: { requested?: string[]; text: string; bugId: string; commentId?: string | null },
): Promise<boolean> {
  const requested = [...new Set(input.requested ?? [])];
  if (requested.length > 0) {
    const linked = await linkAttachments(tx, { ids: requested, uploaderId: agent.ownerId, bugId: input.bugId, commentId: input.commentId ?? null });
    if (linked !== requested.length) {
      throw new IssueApiError(422, "One or more attachmentIds weren't found, belong to someone else, or are already attached.");
    }
  }
  const referenced = attachmentIdsInMarkdown(input.text).filter((id) => !requested.includes(id));
  if (referenced.length > 0) {
    await linkAttachments(tx, { ids: referenced, uploaderId: agent.ownerId, bugId: input.bugId, commentId: input.commentId ?? null });
  }
  return queueAudio(tx, input.bugId, input.commentId ?? null, [...requested, ...referenced], false);
}

/** #1501: a ticket's family for the agent read: `grouping`, `parent` (with `ancestors` from the top down) and `children`. */
async function agentFamilyBrief(issueId: string, visible: Prisma.BugWhereInput) {
  const family = await ticketFamily(issueId, visible);
  const brief = (t: { id: string; number: number; title: string; status: string; grouping: string | null; childCount: number }) =>
    ({ id: t.id, number: t.number, title: t.title, status: t.status, grouping: t.grouping, childCount: t.childCount });
  return {
    grouping: family.grouping,
    parent: family.ancestors.length ? brief(family.ancestors[family.ancestors.length - 1]) : null,
    ancestors: family.ancestors.map(brief),
    children: family.children.map(brief),
  };
}
