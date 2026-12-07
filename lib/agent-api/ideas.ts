import { assetForWork } from "@/lib/marketing/assets";
import { parseTrackFilter } from "@/lib/marketing/track";
import { parseIdeaTrack } from "@/lib/marketing/idea-track";
import { NextResponse, type NextRequest } from "next/server";
import { reportSummarySchema } from "@/lib/validations/report-summary";
import { z } from "zod";
import type { IdeaReviewState, IdeaStatus, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { typeForCategory } from "@/lib/work-category";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import {
  createIdeaWithPolicy,
  decodeCursor,
  hashCreateRequest,
  LIMIT_RANGE_ERROR,
  pageSize,
  toPage,
  type IssueCursor,
} from "@/lib/agent-api/create-policy";
import { issueJson, issueProject } from "@/lib/agent-api/issues";
import { securitySelect, withSecurity, workTypeFilter } from "@/lib/agent-api/work-types";
import { createBugSchema } from "@/lib/validations/issue";
import { attachmentIdsInMarkdown, linkAttachments } from "@/lib/attachment-link";
import { MAX_ATTACHMENTS_PER_ITEM, MAX_UPLOAD_BYTES, checkAttachment } from "@/lib/attachments";
import { MULTIPART_OVERHEAD_BYTES, readLimitedMultipart } from "@/lib/attachment-body";
import { createHash } from "node:crypto";
import { extractMentionedUserIds, normalizeMentions } from "@/lib/mentions";
import { boundSearchTerm, escapeSearchQuery } from "@/lib/search";
import { parseIssueRef } from "@/lib/issue-ref";
import { workflowFor } from "@/lib/workflow";
import { searchWorkItems } from "@/lib/search-index";
import { agentAttachmentUrl } from "@/lib/agent-api/attachment-read";
import { latestIdeaComments } from "@/lib/agent-api/idea-comments";
import { convertVettedIdea } from "@/lib/agent-api/idea-decisions";
import { reviewNewIdea, type JevRecord } from "@/lib/idea-review";
import { HUMAN_APPROVAL_JUDGEMENTS, humanApprovalLabel } from "@/lib/human-approval-defaults";
import { requireHumanApprovalJudgement } from "@/lib/human-approval";
import { structureIdea, type StructuringOutcome } from "@/lib/idea-structuring";
import { budgetJson, linkLlmUsageToIdea, llmBudgetExhaustedMessage, llmBudgetFor, llmUpgradeUrl, microToUsd } from "@/lib/llm-budget";
import { createFinding, SECURITY_SEVERITIES } from "@/lib/security-findings";
import { agentAccess, canSeeType, fallbackTypeId, securityTypeIdFor } from "@/lib/category-access";

/**
 * Ideas through the agent API (#idea-table). Every report is an idea: an
 * agent files one with `POST /api/v1/ideas`, and Jev judges it at once
 * (#jev-review, lib/idea-review.ts): it becomes an issue then, or waits for
 * people to review it. Ideas take no votes.
 * Ideas and issues share one number sequence per organisation (#one-number).
 */

type Scope = { organisationId: string; projectId: string };

const idSchema = z.string().trim().min(1).max(191);
const attachmentIdsSchema = z.array(idSchema).max(MAX_ATTACHMENTS_PER_ITEM).optional();

export const createIdeaSchema = createBugSchema
  .pick({ title: true, description: true, proofLinks: true })
  .extend({
    // #494: no beneficiaryUserId. The reporter is always the agent's owner.
    projectId: idSchema.optional(),
    typeId: z.unknown().optional(),
    /**
     * What the suggestion is: a `fix` or a `feature` (#idea-kind). Ziki files it under the organisation's matching type.
     * Send it on every product idea; `typeId` wins when both are sent.
     */
    kind: z.enum(["fix", "feature"]).optional(),
    /** #marketing-assets: the marketing asset it is about (the About Us page), under its typeId. Marketing ideas only. */
    assetId: idSchema.optional(),
    // Product (the default) or marketing, and why a marketing idea is worth doing (parseIdeaTrack).
    track: z.unknown().optional(),
    rationale: z.unknown().optional(),
    acknowledgeSimilar: z.unknown().optional(),
    /** The owner says this idea was already vetted elsewhere: it becomes an issue at once, held by this agent, In progress (needs `vettedNote`). */
    alreadyVetted: z.boolean().optional(),
    /** Where and by whom it was approved, for example "Approved by Mark, sheet row 42". Shown on the issue. */
    vettedNote: z.string().trim().min(5).max(300).optional(),
    /**
     * #human-approval-gate: the filer's judgement against the project's rules: `none`, or the kind of human approval
     * the idea needs (it is then held until enough people approve it). Required: filing without it is refused, with
     * the rules in the error. Optional here only so that refusal can name the rules.
     */
    humanApproval: z.enum(HUMAN_APPROVAL_JUDGEMENTS).optional(),
    /** Which rule applies; required when `humanApproval` isn't `none`. */
    humanApprovalReason: z.string().trim().min(3).max(500).optional(),
    attachmentIds: attachmentIdsSchema,
    // Up to three plain lines a person can read at a glance (#report-summary). Named for its rule: plain text (#1669).
    summaryPlaintext: reportSummarySchema,
    /**
     * #security-findings: file it as a private security finding. The idea and its issue show a
     * placeholder; the title, summary, description and files are readable only by the owner,
     * workspace owners and admins and security-cleared agents until authorized disclosure.
     */
    security: z.object({ severity: z.enum(SECURITY_SEVERITIES) }).strict().optional(),
  })
  .strict();

export const IDEA_STATUSES = ["open", "converted", "rejected", "archived"] as const satisfies readonly IdeaStatus[];
export const IDEA_REVIEW_STATES = ["live", "needs_review", "needs_escalated_review", "rejected"] as const satisfies readonly IdeaReviewState[];

export const ideaSelect = {
  id: true,
  number: true,
  title: true,
  summary: true,
  description: true,
  source: true,
  track: true,
  rationale: true,
  status: true,
  reviewState: true,
  reviewApprovalsNeeded: true,
  jevResult: true,
  reviews: { select: { decision: true } },
  typeId: true,
  assetId: true,
  proofLinks: true,
  projectId: true,
  reporterId: true,
  beneficiaryUserId: true,
  createdByAgentId: true,
  convertedAt: true,
  archiveReason: true,
  archiveEvidence: true,
  // #801: when an issue made from it went back to it, and why.
  demotedAt: true, demoteSummary: true, demoteDescription: true,
  archiveDuplicateOf: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  humanApprovalKind: true,
  humanApprovalReason: true,
  humanApprovals: { select: { decision: true } },
  issue: { select: { id: true, number: true } },
} satisfies Prisma.IdeaSelect;

type IdeaRow = Prisma.IdeaGetPayload<{ select: typeof ideaSelect }>;

/** What Jev said about an idea, as the API shows it: no prices, which are the organisation's settings. */
function jevJson(value: Prisma.JsonValue | null) {
  const jev = value as JevRecord | null;
  if (!jev) return null;
  return { model: jev.model, outcome: jev.outcome, choice: jev.choice, probabilities: jev.probabilities, confidence: jev.confidence, reason: jev.reason };
}

/** The idea as the API shows it: the issue it became, and where review stands (#jev-review). */
export function ideaJson<T extends IdeaRow>(idea: T, humanApprovalsNeeded = 1) {
  const { issue, rationale, humanApprovals, humanApprovalKind, humanApprovalReason, reviewState, reviewApprovalsNeeded, jevResult, reviews, ...rest } = idea;
  const approvalsCount = (humanApprovals ?? []).filter((a) => a.decision === "approved").length;
  const rejectionsCount = (humanApprovals ?? []).filter((a) => a.decision === "rejected").length;
  // #human-approval-gate: held until enough people approve; a rejection keeps it held.
  const humanApprovalSatisfied = !humanApprovalKind || approvalsCount >= humanApprovalsNeeded;
  return {
    ...rest,
    // Only marketing ideas carry a rationale.
    ...(idea.track === "marketing" ? { rationale } : {}),
    issueId: issue?.id ?? null,
    issueNumber: issue?.number ?? null,
    review: {
      state: reviewState,
      approvalsNeeded: reviewApprovalsNeeded,
      approvals: (reviews ?? []).filter((r) => r.decision === "approve").length,
      rejections: (reviews ?? []).filter((r) => r.decision === "reject").length,
      jev: jevJson(jevResult),
    },
    humanApproval: {
      required: Boolean(humanApprovalKind),
      kind: humanApprovalKind ?? null,
      label: humanApprovalKind ? humanApprovalLabel(humanApprovalKind) : null,
      reason: humanApprovalReason ?? null,
      approvalsCount,
      rejectionsCount,
      needed: humanApprovalsNeeded,
      satisfied: humanApprovalSatisfied,
      held: idea.status === "open" && !humanApprovalSatisfied,
    },
  };
}

/**
 * `?track=`, `?status=`, `?review=`, `?security=`, `?typeId=`, `?q=` and the shared cursor, newest first.
 * `db` is the asking agent's client (`agentAccess`): ideas in a type it may not see are left out.
 */
export async function listAgentIdeas(scope: Scope, params: URLSearchParams, db: PrismaClient = prisma) {
  const track = parseTrackFilter(params.get("track"));
  if (!track.ok) throw new IssueApiError(400, track.message, { error: "invalid_request", field: "track" });
  const rawStatus = params.get("status");
  if (rawStatus && !(IDEA_STATUSES as readonly string[]).includes(rawStatus)) {
    throw new IssueApiError(400, `status must be one of ${IDEA_STATUSES.join(", ")}.`);
  }
  const rawReview = params.get("review");
  if (rawReview && !(IDEA_REVIEW_STATES as readonly string[]).includes(rawReview)) {
    throw new IssueApiError(400, `review must be one of ${IDEA_REVIEW_STATES.join(", ")}.`);
  }
  const cursorRaw = params.get("cursor");
  const cursor = decodeCursor(cursorRaw);
  if (cursorRaw !== null && !cursor) throw new IssueApiError(400, "Invalid cursor.");
  const limit = pageSize(params.get("limit"));
  if (limit === null) throw new IssueApiError(400, LIMIT_RANGE_ERROR);
  const { humanApprovalsNeeded } = await workflowFor(scope.projectId);
  const q = params.get("q")?.trim();
  const term = q ? escapeSearchQuery(boundSearchTerm(q)) : null;
  const where: Prisma.IdeaWhereInput = {
    ...scope,
    track: track.track,
    isDeleted: false,
    ...(rawStatus ? { status: rawStatus as IdeaStatus } : {}),
    ...(rawReview ? { reviewState: rawReview as IdeaReviewState } : {}),
    // #category-access: only security work, none of it, or one type.
    ...(workTypeFilter(params) ?? {}),
  };
  // A search term joins the type filter's AND rather than replacing it.
  const matching = (match: Prisma.IdeaWhereInput): Prisma.IdeaWhereInput[] => [...((where.AND ?? []) as Prisma.IdeaWhereInput[]), match];
  let rows;
  if (q && boundSearchTerm(q).length >= 3) {
    try {
      const filters = [
        ...(rawStatus ? [`status:=${rawStatus}`] : []),
        // Typesense supports numeric ranges, not string range filters. Fetch
        // through the cursor timestamp, then apply the full (time, id) cursor
        // predicate in PostgreSQL before counting the page.
        ...(cursor ? [`createdAt:<=${cursor.createdAt.getTime()}`] : []),
      ];
      const batchSize = limit + 1;
      const ids: string[] = [];
      let pageNumber = 1;
      let found = 0;
      while (true) {
        const batch = await searchWorkItems({ query: boundSearchTerm(q), kind: "idea", organisationId: scope.organisationId, projectId: scope.projectId, track: track.track, page: pageNumber, perPage: batchSize, sortBy: "createdAt:desc,sourceId:desc", queryBy: "title(infix:always),description(infix:always)", extraFilters: filters });
        found = batch.found;
        if (pageNumber === 1 && found === 0) throw new Error("Typesense returned no candidates; verifying with PostgreSQL.");
        ids.push(...batch.hits.map((hit) => hit.id));
        const currentRows = await db.idea.findMany({
          where: { ...where, ...(cursor ? ideaCursorWhere(cursor) : {}), id: { in: ids } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, select: ideaListSelect,
        });
        const literalQuery = boundSearchTerm(q).toLocaleLowerCase();
        rows = currentRows.filter((row) => row.title.toLocaleLowerCase().includes(literalQuery) || row.description.toLocaleLowerCase().includes(literalQuery));
        if (rows.length > limit || pageNumber * batchSize >= found || batch.hits.length === 0) break;
        pageNumber += 1;
      }
      const sourceCount = await db.idea.count({ where: { ...where, ...(term ? { AND: matching({ OR: [{ title: { contains: term, mode: "insensitive" as const } }, { description: { contains: term, mode: "insensitive" as const } }] }) } : {}), ...(cursor ? ideaCursorWhere(cursor) : {}) } });
      if (rows.length < Math.min(limit + 1, sourceCount)) throw new Error("Typesense candidate page is incomplete; verifying with PostgreSQL.");
    } catch (error) {
      console.error("[agent-api/ideas] Typesense search failed; using PostgreSQL", error);
      rows = await db.idea.findMany({ where: { ...where, ...(term ? { AND: matching({ OR: [{ title: { contains: term, mode: "insensitive" as const } }, { description: { contains: term, mode: "insensitive" as const } }] }) } : {}), ...(cursor ? ideaCursorWhere(cursor) : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, select: ideaListSelect });
    }
  } else {
    rows = await db.idea.findMany({ where: { ...where, ...(term ? { AND: matching({ OR: [{ title: { contains: term, mode: "insensitive" as const } }, { description: { contains: term, mode: "insensitive" as const } }] }) } : {}), ...(cursor ? ideaCursorWhere(cursor) : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, select: ideaListSelect });
  }
  const page = toPage(rows, limit);
  // #category-access: each idea says whether it is security work, as its detail read does.
  return { ...page, items: page.items.map((row) => ideaJson(withSecurity(row), humanApprovalsNeeded)) };
}

const ideaListSelect = { ...ideaSelect, ...securitySelect } satisfies Prisma.IdeaSelect;

function ideaCursorWhere(cursor: IssueCursor): Prisma.IdeaWhereInput {
  return {
    OR: [
      { createdAt: { lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
    ],
  };
}

/** `ref` is the idea's number (`12`) or its id. */
export async function findIdea(scope: Scope, ref: string, db: PrismaClient = prisma) {
  const parsed = parseIssueRef(ref);
  return db.idea.findFirst({
    where: { ...scope, isDeleted: false, ...(parsed.kind === "number" ? { number: parsed.number } : { id: parsed.id }) },
    select: { id: true },
  });
}

/**
 * `db` is the asking agent's client (`agentAccess`): the same one its lists read through, so an idea it can open is in
 * its lists and one it may not see is a 404 here.
 */
export async function readAgentIdea(scope: Scope, ref: string, db: PrismaClient = prisma) {
  const found = await findIdea(scope, ref, db);
  if (!found) throw new IssueApiError(404, "Idea not found.");
  const [idea, { humanApprovalsNeeded }] = await Promise.all([
    db.idea.findUniqueOrThrow({
      where: { id: found.id },
      select: {
        ...ideaSelect,
        ...securitySelect,
        reporterId: true,
        attachments: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, filename: true, contentType: true, size: true, createdAt: true },
        },
      },
    }),
    workflowFor(scope.projectId),
  ]);
  const json = ideaJson(withSecurity(idea), humanApprovalsNeeded);
  // #722: each file with the URL an agent reads it from, with its key.
  return {
    ...json,
    attachments: idea.attachments.map((file) => ({ ...file, url: agentAttachmentUrl(file.id) })),
    // #idea-comments: its latest 100 comments, newest first, as an issue read keeps; page with GET .../comments.
    comments: await latestIdeaComments(idea.id),
  };
}

async function normalizeOrganisationMentions(db: Prisma.TransactionClient, organisationId: string, body: string) {
  const ids = extractMentionedUserIds(body);
  const users = ids.length
    ? await db.user.findMany({ where: { id: { in: ids }, memberships: { some: { organisationId } } }, select: { id: true, name: true } })
    : [];
  return normalizeMentions(body, new Map(users.map((user) => [user.id, user.name])));
}

/** Files the agent's owner uploaded, by id (all must link) or linked from the text (best effort). */
async function linkAgentIdeaAttachments(
  tx: Prisma.TransactionClient,
  agent: AgentContext,
  input: { requested?: string[]; text: string; ideaId: string },
): Promise<void> {
  const target = { ideaId: input.ideaId };
  const requested = [...new Set(input.requested ?? [])];
  if (requested.length > 0) {
    const linked = await linkAttachments(tx, { ids: requested, uploaderId: agent.ownerId, ...target });
    if (linked !== requested.length) {
      throw new IssueApiError(422, "One or more attachmentIds weren't found, belong to someone else, or are already attached.");
    }
  }
  const referenced = attachmentIdsInMarkdown(input.text).filter((id) => !requested.includes(id));
  if (referenced.length > 0) {
    await linkAttachments(tx, { ids: referenced, uploaderId: agent.ownerId, ...target });
  }
}

/** `POST /api/v1/ideas`: an agent files a report, which is always an idea. */
/**
 * The create body (#722): JSON, or multipart/form-data with the same JSON in a
 * `payload` part and up to 5 `file` parts. Every file is checked before any is
 * stored, so one bad file creates nothing. Stored files join `attachmentIds`;
 * `digests` (their SHA-256) stand in for those new ids in the idempotency
 * hash, so a replay with the same files matches.
 */
async function ideaCreateBody(agent: AgentContext, request: NextRequest): Promise<{ body: unknown; uploaded: string[]; digests: string[] }> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) return { body: await issueJson(request), uploaded: [], digests: [] };
  const read = await readLimitedMultipart(request, MAX_ATTACHMENTS_PER_ITEM * MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES);
  if (!read.ok) {
    const message = read.reason === "too-large" ? "Over the size limit: up to 5 files of 5 MB each (10 MB for audio)." : "Send multipart/form-data with a `payload` part and `file` parts.";
    throw new IssueApiError(read.status, message);
  }
  const raw = read.form.get("payload");
  if (typeof raw !== "string") throw new IssueApiError(400, "Send the JSON fields as a `payload` part.");
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new IssueApiError(400, "The `payload` part is not valid JSON.");
  }
  const files = read.form.getAll("file").filter((part): part is File => typeof part !== "string");
  const existing = Array.isArray(body.attachmentIds) ? body.attachmentIds : [];
  if (existing.length + files.length > MAX_ATTACHMENTS_PER_ITEM) {
    throw new IssueApiError(422, `At most ${MAX_ATTACHMENTS_PER_ITEM} attachments per idea.`);
  }
  const checked: { bytes: Uint8Array; filename: string; contentType: string }[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = checkAttachment(bytes, file.name);
    if (!check.ok) throw new IssueApiError(check.reason === "too-large" ? 413 : 415, `${file.name}: ${check.error}`);
    checked.push({ bytes, filename: check.filename, contentType: check.contentType });
  }
  const uploaded: string[] = [];
  for (const file of checked) {
    const saved = await prisma.attachment.create({
      data: { uploaderId: agent.ownerId, filename: file.filename, contentType: file.contentType, size: file.bytes.byteLength, data: Buffer.from(file.bytes) },
      select: { id: true },
    });
    uploaded.push(saved.id);
  }
  const digests = checked.map((file) => createHash("sha256").update(file.bytes).digest("hex"));
  return { body: { ...body, attachmentIds: [...existing, ...uploaded] }, uploaded, digests };
}

/** Removes files a failed or replayed multipart create stored and nothing took. */
async function dropUnused(uploaded: string[]): Promise<void> {
  if (!uploaded.length) return;
  await prisma.attachment
    .deleteMany({ where: { id: { in: uploaded }, bugId: null, ideaId: null, commentId: null } })
    .catch((error: unknown) => console.error("[ideas] dropping unused uploads failed", error));
}

/**
 * `POST /api/v1/ideas`, and `POST /api/v1/ideas/llm-structured` with `llmStructured` (#llm-budget): the same create,
 * with Ziki's LLM writing the title and description up first, charged to the organisation's daily LLM allowance.
 */
export async function createAgentIdea(agent: AgentContext, request: NextRequest, options: { llmStructured?: boolean } = {}) {
  const { body, uploaded, digests } = await ideaCreateBody(agent, request);
  try {
    const response = await createIdeaFromBody(agent, request, body, uploaded, digests, options.llmStructured === true);
    if (response.status !== 201) await dropUnused(uploaded);
    return response;
  } catch (error) {
    await dropUnused(uploaded);
    throw error;
  }
}

async function createIdeaFromBody(agent: AgentContext, request: NextRequest, body: unknown, uploaded: string[], digests: string[], llmStructured: boolean) {
  const input = createIdeaSchema.parse(body);
  const fields = parseIdeaTrack(input);
  if (!fields.ok) {
    throw new IssueApiError(400, fields.message, { error: "invalid_request", message: fields.message, field: fields.field });
  }
  const { track, rationale } = fields.value;
  assertVettedFields(input);
  if (input.humanApproval && input.humanApproval !== "none" && input.alreadyVetted) {
    const message = "An idea that needs human approval cannot skip the gate with alreadyVetted.";
    throw new IssueApiError(409, message, { error: "human_approval_required", message });
  }
  const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
  // #human-approval-gate: the filer judges the idea against the rules, as every verdict does.
  const judgement = await requireHumanApprovalJudgement(input, scope.projectId);
  const beneficiaryUserId = agent.ownerId;
  const severity = input.security?.severity ?? null;
  // #idea-kind: a Fix or a Feature is filed under the organisation's type for it. #category-access: a security finding
  // is filed in the Security type, and product work with no type is General; the agent must be allowed the type.
  const typeId = severity
    ? await securityTypeIdFor(scope.organisationId)
    : (input.typeId === "" ? undefined : input.typeId) ?? (input.kind ? await typeIdForKind(scope.organisationId, input.kind) : undefined) ?? (track === "product" ? await fallbackTypeId(scope.organisationId) : undefined);
  const access = await agentAccess(agent);
  if (typeof typeId === "string" && !canSeeType(access.viewer, typeId)) {
    const message = "This agent isn't allowed work of that type in this organisation.";
    throw new IssueApiError(403, message, { error: "type_not_allowed", message, field: "typeId" });
  }
  let converted: { issueId: string; issueNumber: number; claimId: string; claimStatus: "active"; claimedAt: string } | null = null;
  const requestHash = hashCreateRequest({
    projectId: scope.projectId,
    beneficiaryUserId,
    title: input.title,
    summary: input.summaryPlaintext,
    description: input.description,
    proofLinks: input.proofLinks,
    typeId: input.typeId ?? null,
    acknowledgeSimilar: input.acknowledgeSimilar ?? null,
    // Product requests hash as they always did, so their keys keep replaying.
    ...(track === "marketing" ? { track, rationale } : {}),
    ...(input.alreadyVetted ? { alreadyVetted: true, vettedNote: input.vettedNote } : {}),
    // A flag changes what is made, so a replay must send the same one; `none` hashes as before.
    ...(judgement.kind ? { humanApproval: judgement.kind, humanApprovalReason: judgement.reason } : {}),
    // Files sent in this request hash by content, not by the ids they were just given (#722).
    ...(input.attachmentIds?.filter((id) => !uploaded.includes(id)).length
      ? { attachmentIds: [...new Set(input.attachmentIds.filter((id) => !uploaded.includes(id)))].sort() }
      : {}),
    ...(digests.length ? { files: [...digests].sort() } : {}),
    ...(input.assetId ? { assetId: input.assetId } : {}),
    ...(input.security ? { security: input.security.severity } : {}),
    // The LLM route makes a different idea from the same body, so a key can't replay across the two routes.
    ...(llmStructured ? { llmStructured: true } : {}),
  });
  // #llm-budget: what the LLM made of it. A marketing task and a security finding are never sent (as on the web form).
  const llm: { outcome: StructuringOutcome | null } = { outcome: null };
  const skipLlm = !llmStructured ? null : track !== "product" ? "marketing_track" as const : severity ? "security_finding" as const : null;
  const result = await createIdeaWithPolicy({
    agent,
    projectId: scope.projectId,
    idempotencyKey: request.headers.get("Idempotency-Key"),
    requestHash,
    title: input.title,
    typeId,
    track,
    // #737: the body field, or ?acknowledgeSimilar=true in the query string.
    acknowledgeSimilar: input.acknowledgeSimilar ?? request.nextUrl.searchParams.get("acknowledgeSimilar") ?? undefined,
    // Only after every check (replay, type, similar titles) passes, so a refused or replayed request never pays.
    ...(llmStructured && !skipLlm
      ? { prepare: async () => { llm.outcome = await structureForAgent(agent, scope.organisationId, input); } }
      : {}),
    insert: async (tx, policy) => {
      const member = await tx.membership.findUnique({
        where: { organisationId_userId: { organisationId: scope.organisationId, userId: beneficiaryUserId } },
        select: { userId: true },
      });
      if (!member) throw new IssueApiError(422, "The beneficiary must be a member of the organisation.");
      const structured = llm.outcome?.status === "structured" ? llm.outcome : null;
      const title = structured?.idea.title ?? input.title;
      const description = await normalizeOrganisationMentions(tx, scope.organisationId, structured?.idea.description ?? input.description);
      const assetId = await assetForWork(tx, scope.organisationId, input.assetId, track, policy.typeId, title);
      const idea = await tx.idea.create({
        data: {
          ...scope,
          typeId: policy.typeId,
          assetId,
          title,
          summary: input.summaryPlaintext,
          description,
          track,
          rationale,
          proofLinks: input.proofLinks,
          reporterId: beneficiaryUserId,
          beneficiaryUserId,
          createdByAgentId: agent.agentId,
          ...(judgement.kind ? { humanApprovalKind: judgement.kind, humanApprovalReason: judgement.reason } : {}),
        },
        select: { id: true, number: true },
      });
      if (structured) await linkLlmUsageToIdea(tx, structured.usageId, idea.id);
      // #security-findings: its severity; the text is the idea's own.
      if (severity) {
        await createFinding(tx, { ...scope, ideaId: idea.id, reporterId: beneficiaryUserId, severity, title, summary: input.summaryPlaintext, description });
      }
      await linkAgentIdeaAttachments(tx, agent, { requested: input.attachmentIds, text: description, ideaId: idea.id });
      await audit(agent, "idea.created", `idea:${idea.id}`, { beneficiaryUserId, number: idea.number }, { db: tx });
      await publish(tx, {
        organisationId: scope.organisationId,
        type: "idea.created",
        payload: { ideaId: idea.id, ideaNumber: idea.number, projectId: scope.projectId, beneficiaryUserId, ...(severity ? { security: { severity } } : {}) },
        actorAgentId: agent.agentId,
        projectId: scope.projectId,
      });
      // Already vetted: the idea becomes an issue now, and the note goes on the audit log with it.
      if (input.alreadyVetted && input.vettedNote) {
        await audit(agent, "idea.vetted", `idea:${idea.id}`, { vettedNote: input.vettedNote, number: idea.number }, { db: tx });
        const made = await convertVettedIdea(tx, agent, scope.projectId, idea.id, input.vettedNote);
        converted = { issueId: made.issueId, issueNumber: made.issueNumber, claimId: made.claimId, claimStatus: made.claimStatus, claimedAt: made.claimedAt };
      }
      return idea;
    },
  });
  if (result.status !== 200 && result.status !== 201) return NextResponse.json(result, { status: result.status });
  // #jev-review: Jev judges the new idea now: it goes live as an issue, or waits for review. Never on a replay (it was
  // judged when first filed) or an already-vetted filing (it is an issue already). Never fails the request.
  if (result.status === 201 && !result.replayed && !input.alreadyVetted) {
    await reviewNewIdea(result.ideaId, { organisationId: scope.organisationId, agentId: agent.agentId });
  }
  // A reused key can refer to another project; never return an out-of-scope idea.
  const idea = await readAgentIdea(scope, result.ideaId, access.db);
  return NextResponse.json({
    idea,
    replayed: result.replayed,
    ...(input.alreadyVetted ? { converted: converted ?? (idea.issueId && idea.issueNumber ? { issueId: idea.issueId, issueNumber: idea.issueNumber } : null) } : {}),
    ...(llmStructured ? { llm: await llmJson(scope.organisationId, idea.id, result.replayed, skipLlm, llm.outcome) } : {}),
  }, { status: result.status });
}

/**
 * #llm-budget: the LLM call for `POST /api/v1/ideas/llm-structured`. Anything but a write-up (or a body already in the
 * standard headings, saved as sent) refuses the request: nothing is created, and the key is free for a retry.
 */
async function structureForAgent(agent: AgentContext, organisationId: string, input: { title: string; description: string }): Promise<StructuringOutcome> {
  const outcome = await structureIdea({ title: input.title, description: input.description }, { organisationId, agentId: agent.agentId });
  if (outcome.status === "structured" || (outcome.status === "skipped" && outcome.reason === "already_structured")) return outcome;
  if (outcome.status === "budget_exhausted") {
    const message = llmBudgetExhaustedMessage();
    throw new IssueApiError(402, message, {
      error: "llm_budget_exhausted",
      message,
      upgradeUrl: llmUpgradeUrl(),
      budget: budgetJson(outcome.budget),
    });
  }
  if (outcome.status === "failed") {
    const message = "Ziki's LLM couldn't write this idea up, so nothing was created. Retry, or file it as written with POST /api/v1/ideas.";
    throw new IssueApiError(502, message, {
      error: "llm_structuring_failed",
      message,
      usage: outcome.usage ? usageJson(outcome.usage) : null,
      budget: budgetJson(outcome.budget),
    });
  }
  const message = "Ziki's LLM is not available on this server right now, so nothing was created. File it as written with POST /api/v1/ideas.";
  throw new IssueApiError(503, message, { error: "llm_unavailable", message });
}

function usageJson(usage: { model: string; inputTokens: number; outputTokens: number; costMicroUsd: number }) {
  return { model: usage.model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: microToUsd(usage.costMicroUsd) };
}

/** The `llm` block of an LLM-structured create: what the LLM did, what it cost and what is left today. */
async function llmJson(
  organisationId: string,
  ideaId: string,
  replayed: boolean,
  skipped: "marketing_track" | "security_finding" | null,
  outcome: StructuringOutcome | null,
) {
  const budget = budgetJson(await llmBudgetFor(organisationId));
  if (replayed) {
    // A replay made no call: report the one that wrote the idea, if one did.
    const row = await prisma.llmUsage.findFirst({
      where: { organisationId, ideaId, status: "settled" },
      orderBy: { createdAt: "asc" },
      select: { model: true, inputTokens: true, outputTokens: true, costMicroUsd: true },
    });
    return { structured: Boolean(row), skipped: row ? null : "already_structured", usage: row ? usageJson(row) : null, charged: false, budget };
  }
  if (outcome?.status === "structured") return { structured: true, skipped: null, usage: usageJson(outcome.usage), charged: true, budget };
  return { structured: false, skipped: skipped ?? "already_structured", usage: null, charged: false, budget };
}

/** alreadyVetted and vettedNote go together: a vetted idea says where it was approved, and a note alone means nothing. */
export function assertVettedFields(input: { alreadyVetted?: boolean; vettedNote?: string }) {
  if (input.alreadyVetted && !input.vettedNote) {
    const message = "Say where it was approved: send a vettedNote with alreadyVetted, for example \"Approved by Mark, sheet row 42\".";
    throw new IssueApiError(400, message, { error: "invalid_request", message, field: "vettedNote" });
  }
  if (input.vettedNote && !input.alreadyVetted) {
    const message = "vettedNote is only for an idea sent with alreadyVetted: true.";
    throw new IssueApiError(400, message, { error: "invalid_request", message, field: "alreadyVetted" });
  }
}

/** The organisation's type for a Fix or a Feature (lib/work-category.ts `typeForCategory`), or undefined when it has none. */
async function typeIdForKind(organisationId: string, kind: "fix" | "feature"): Promise<string | undefined> {
  const types = await prisma.issueType.findMany({ where: { organisationId }, select: { id: true, name: true } });
  return typeForCategory(kind, types)?.id;
}
