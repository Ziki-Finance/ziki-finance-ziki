import { assetForWork } from "@/lib/marketing/assets";
import { parseIdeaTrack } from "@/lib/marketing/idea-track";
import { NextResponse, type NextRequest } from "next/server";
import { reportSummarySchema } from "@/lib/validations/report-summary";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { typeForCategory } from "@/lib/work-category";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { IssueApiError } from "@/lib/agent-api/errors";
import { publish } from "@/lib/agent-api/events";
import { createTicketWithPolicy, hashCreateRequest } from "@/lib/agent-api/create-policy";
import { issueJson, issueProject, normalizeOrganisationMentions, readAgentIssue } from "@/lib/agent-api/issues";
import { createBugSchema } from "@/lib/validations/issue";
import { attachmentIdsInMarkdown, linkAttachments } from "@/lib/attachment-link";
import { MAX_ATTACHMENTS_PER_ITEM, MAX_UPLOAD_BYTES, checkAttachment } from "@/lib/attachments";
import { MULTIPART_OVERHEAD_BYTES, readLimitedMultipart } from "@/lib/attachment-body";
import { createHash } from "node:crypto";
import { holdVettedTicket, reviewNewTicket } from "@/lib/ticket-review";
import { structureIdea, STRUCTURING_PURPOSE, type StructuringOutcome } from "@/lib/idea-structuring";
import { queueAudio, startAudioAfterResponse, VOICE_DESCRIPTION, VOICE_SUMMARY, VOICE_TITLE } from "@/lib/jobs/audio";
import { findSecrets } from "@/lib/security/secrets";
import { budgetJson, linkLlmUsageToTicket, llmBudgetExhaustedMessage, llmBudgetFor, llmUpgradeUrl, microToUsd } from "@/lib/llm-budget";
import { createFinding, SECURITY_SEVERITIES } from "@/lib/security-findings";
import { agentAccess, canSeeType, fallbackTypeId, securityTypeIdFor } from "@/lib/category-access";
import { createdSummary } from "@/lib/activity-log";
import { moveTo } from "@/lib/issue-substatus";

/**
 * An agent files a ticket (#one-ticket): `POST /api/v1/issues`, or `POST /api/v1/issues/llm-structured` to have Ziki's
 * LLM write it up first. There is one kind of ticket. A new one starts in Feedback · Needs review and Jev judges it at
 * once (#jev-review, lib/ticket-review.ts): Open, which anyone's agent may claim, or held for people to review. One
 * filed already vetted starts Open and is held by the filing agent, In progress.
 */

const idSchema = z.string().trim().min(1).max(191);
const attachmentIdsSchema = z.array(idSchema).max(MAX_ATTACHMENTS_PER_ITEM).optional();

export const createTicketSchema = createBugSchema
  .pick({ title: true, description: true, proofLinks: true })
  .extend({
    // #494: no beneficiaryUserId. The reporter is always the agent's owner.
    projectId: idSchema.optional(),
    typeId: z.unknown().optional(),
    /**
     * What the suggestion is: a `fix` or a `feature` (#idea-kind). Ziki files it under the organisation's matching type.
     * Send it on every product ticket; `typeId` wins when both are sent.
     */
    kind: z.enum(["fix", "feature"]).optional(),
    /** #marketing-assets: the marketing asset it is about (the About Us page), under its typeId. Marketing work only. */
    assetId: idSchema.optional(),
    // Product (the default) or marketing, and why marketing work is worth doing (parseIdeaTrack).
    track: z.unknown().optional(),
    rationale: z.unknown().optional(),
    acknowledgeSimilar: z.unknown().optional(),
    /** The owner says this was already vetted elsewhere: it starts Open, held by this agent, In progress (needs `vettedNote`). */
    alreadyVetted: z.boolean().optional(),
    /** Where and by whom it was approved, for example "Approved by Mark, sheet row 42". Shown on the issue. */
    vettedNote: z.string().trim().min(5).max(300).optional(),
    attachmentIds: attachmentIdsSchema,
    // Up to three plain lines a person can read at a glance (#report-summary). Named for its rule: plain text (#1669).
    summaryPlaintext: reportSummarySchema,
    /**
     * #security-findings: file it as a private security finding. The ticket shows a
     * placeholder; the title, summary, description and files are readable only by the owner,
     * workspace owners and admins and security-cleared agents until authorized disclosure.
     */
    security: z.object({ severity: z.enum(SECURITY_SEVERITIES) }).strict().optional(),
  })
  .strict();

/** Files the agent's owner uploaded, by id (all must link) or linked from the text (best effort). */
async function linkAgentTicketAttachments(
  tx: Prisma.TransactionClient,
  agent: AgentContext,
  input: { requested?: string[]; text: string; bugId: string },
): Promise<void> {
  const target = { bugId: input.bugId };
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

/**
 * The create body (#722): JSON, or multipart/form-data with the same JSON in a
 * `payload` part and up to 5 `file` parts. Every file is checked before any is
 * stored, so one bad file creates nothing. Stored files join `attachmentIds`;
 * `digests` (their SHA-256) stand in for those new ids in the idempotency
 * hash, so a replay with the same files matches.
 */
async function ticketCreateBody(agent: AgentContext, request: NextRequest, llmStructured: boolean): Promise<{ body: unknown; uploaded: string[]; digests: string[] }> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) return { body: await issueJson(request), uploaded: [], digests: [] };
  const read = await readLimitedMultipart(request, MAX_ATTACHMENTS_PER_ITEM * MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES);
  if (!read.ok) {
    const message = read.reason === "too-large" ? "Over the size limit: up to 5 files of 5 MB each (10 MB for audio)." : "Send multipart/form-data with a `payload` part and `file` parts.";
    throw new IssueApiError(read.status, message);
  }
  const raw = read.form.get("payload") ?? (llmStructured ? "{}" : null);
  if (typeof raw !== "string") throw new IssueApiError(400, "Send the JSON fields as a `payload` part.");
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new IssueApiError(400, "The `payload` part is not valid JSON.");
  }
  if (!body || Array.isArray(body) || typeof body !== "object") throw new IssueApiError(400, "Send an object as the payload.");
  if (findSecrets(raw).length) throw new IssueApiError(422, "Remove credentials from the report before filing.");
  const audio = llmStructured ? read.form.getAll("audio") : [];
  if (audio.some(part => typeof part === "string")) throw new IssueApiError(415, "Attach a recording as a file.");
  const files = [...read.form.getAll("file"), ...audio]
    .filter((part): part is File => typeof part !== "string");
  const existing = Array.isArray(body.attachmentIds) ? body.attachmentIds : [];
  if (existing.length + files.length > MAX_ATTACHMENTS_PER_ITEM) {
    throw new IssueApiError(422, `At most ${MAX_ATTACHMENTS_PER_ITEM} attachments per ticket.`);
  }
  const checked: { bytes: Uint8Array; filename: string; contentType: string }[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = checkAttachment(bytes, file.name);
    if (!check.ok) throw new IssueApiError(check.reason === "too-large" ? 413 : 415, `${file.name}: ${check.error}`);
    if (audio.includes(file) && check.kind !== "audio") throw new IssueApiError(415, "The audio part must be a recording.");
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
    .deleteMany({ where: { id: { in: uploaded }, bugId: null, commentId: null } })
    .catch((error: unknown) => console.error("[file-ticket] dropping unused uploads failed", error));
}

/**
 * `POST /api/v1/issues`, and `POST /api/v1/issues/llm-structured` with `llmStructured` (#llm-budget): the same create,
 * with Ziki's LLM writing the title and description up first, charged to the organisation's daily LLM allowance.
 */
export async function createAgentTicket(agent: AgentContext, request: NextRequest, options: { llmStructured?: boolean } = {}) {
  const { body, uploaded, digests } = await ticketCreateBody(agent, request, options.llmStructured === true);
  try {
    const response = await createTicketFromBody(agent, request, body, uploaded, digests, options.llmStructured === true);
    if (response.status !== 201) await dropUnused(uploaded);
    return response;
  } catch (error) {
    await dropUnused(uploaded);
    throw error;
  }
}

async function createTicketFromBody(agent: AgentContext, request: NextRequest, body: unknown, uploaded: string[], digests: string[], llmStructured: boolean) {
  const parts = llmStructured ? z.object({ attachmentIds: attachmentIdsSchema }).safeParse(body) : null;
  const ids = parts?.success ? parts.data.attachmentIds : undefined;
  // Include linked recordings for a replay. Ownership is checked again by the
  // atomic link, so a new submission cannot reuse another ticket's files.
  const voice = !!(ids?.length && await prisma.attachment.findFirst({
    where: { id: { in: ids }, uploaderId: agent.ownerId, contentType: { startsWith: "audio/" } }, select: { id: true },
  }));
  const defaults = voice ? {
    title: VOICE_TITLE,
    summaryPlaintext: VOICE_SUMMARY,
    description: VOICE_DESCRIPTION,
  } : null;
  const report = defaults ? { ...defaults, ...(body as object) } : null;
  if (report && typeof report.description === "string" && report.description.trim().length < 10) {
    report.description = report.description.trim() ? "Voice note — " + report.description.trim() : VOICE_DESCRIPTION;
  }
  const input = createTicketSchema.parse(report ?? body);
  const fields = parseIdeaTrack(input);
  if (!fields.ok) {
    throw new IssueApiError(400, fields.message, { error: "invalid_request", message: fields.message, field: fields.field });
  }
  const { track, rationale } = fields.value;
  assertVettedFields(input);
  const scope = await issueProject(agent, request.nextUrl.searchParams, input.projectId);
  const beneficiaryUserId = agent.ownerId;
  const severity = input.security?.severity ?? null;
  if (voice && (severity || track !== "product" || input.alreadyVetted)) {
    throw new IssueApiError(422, "Use ordinary ticket filing to attach recordings to private, marketing or already vetted work.");
  }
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
  const vettedHold: { claim: { claimId: string; claimStatus: "active"; claimedAt: string } | null } = { claim: null };
  const referencedIds = [...new Set(input.attachmentIds?.filter(id => !uploaded.includes(id)))];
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
    // Files sent in this request hash by content, not by the ids they were just given (#722).
    ...(referencedIds.length ? { attachmentIds: voice ? referencedIds : referencedIds.sort() } : {}),
    ...(digests.length ? { files: voice ? digests : [...digests].sort() } : {}),
    ...(input.assetId ? { assetId: input.assetId } : {}),
    ...(input.security ? { security: input.security.severity } : {}),
    // The LLM route makes a different ticket from the same body, so a key can't replay across the two routes.
    ...(llmStructured ? { llmStructured: true } : {}),
  });
  // #llm-budget: what the LLM made of it. A marketing task and a security finding are never sent (as on the web form).
  const llm: { outcome: StructuringOutcome | null } = { outcome: null };
  const skipLlm = !llmStructured ? null : track !== "product" ? "marketing_track" as const : severity ? "security_finding" as const : null;
  const result = await createTicketWithPolicy({
    agent,
    projectId: scope.projectId,
    idempotencyKey: request.headers.get("Idempotency-Key"),
    requestHash,
    // A placeholder is not a title to compare against other people's reports.
    title: voice && input.title === VOICE_TITLE ? "" : input.title,
    typeId,
    track,
    // #737: the body field, or ?acknowledgeSimilar=true in the query string.
    acknowledgeSimilar: input.acknowledgeSimilar ?? request.nextUrl.searchParams.get("acknowledgeSimilar") ?? undefined,
    // Only after every check (replay, type, similar titles) passes, so a refused or replayed request never pays.
    ...(llmStructured && !skipLlm && !voice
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
      const vetted = Boolean(input.alreadyVetted && input.vettedNote);
      const at = new Date();
      const ticket = await tx.bug.create({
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
          // Already vetted: approved as it is filed. Otherwise Feedback until Jev (or people) approve it.
          ...moveTo(vetted ? "open" : "needs_review"),
          ...(vetted ? { vettedAt: at } : {}),
          activities: {
            create: {
              actorId: beneficiaryUserId,
              type: "created",
              summary: vetted ? `${createdSummary(title)}, marked already vetted: ${input.vettedNote}` : createdSummary(title),
              metadata: vetted ? { vettedNote: input.vettedNote } : {},
            },
          },
        },
        select: { id: true, number: true },
      });
      if (structured) await linkLlmUsageToTicket(tx, structured.usageId, ticket.id);
      // #security-findings: its severity; the text is the ticket's own.
      if (severity) {
        await createFinding(tx, { ...scope, bugId: ticket.id, reporterId: beneficiaryUserId, severity, title, summary: input.summaryPlaintext, description });
      }
      await linkAgentTicketAttachments(tx, agent, { requested: input.attachmentIds, text: description, bugId: ticket.id });
      if (!severity && track === "product") {
        const queued = await queueAudio(tx, ticket.id, null, [...(input.attachmentIds ?? []), ...attachmentIdsInMarkdown(description)], voice);
        if (voice && !queued) throw new IssueApiError(422, "This recording cannot be sent for transcription.");
      }
      await audit(agent, "issue.created", `issue:${ticket.id}`, { beneficiaryUserId, number: ticket.number }, { db: tx, bugId: ticket.id });
      await publish(tx, {
        organisationId: scope.organisationId,
        type: "issue.created",
        bugId: ticket.id,
        payload: {
          issueId: ticket.id, issueNumber: ticket.number, projectId: scope.projectId, beneficiaryUserId,
          substatus: vetted ? "open" : "needs_review",
          ...(severity ? { security: { severity } } : {}),
        },
        actorAgentId: agent.agentId,
        projectId: scope.projectId,
      });
      // Already vetted: the filing agent holds it now, and the note goes on the audit log with it.
      if (vetted) {
        await audit(agent, "issue.vetted", `issue:${ticket.id}`, { vettedNote: input.vettedNote, number: ticket.number }, { db: tx, bugId: ticket.id });
        vettedHold.claim = await holdVettedTicket(tx, agent, { id: ticket.id, projectId: scope.projectId }, at);
      }
      return ticket;
    },
  });
  if (result.status !== 200 && result.status !== 201) return NextResponse.json(result, { status: result.status });
  // #jev-review: Jev judges the new ticket now: Open, or held for review. Never on a replay (it was judged when first
  // filed) or an already-vetted filing (it is Open already). Never fails the request.
  if (result.status === 201 && !result.replayed && !input.alreadyVetted && !voice) {
    await reviewNewTicket(result.ticketId, { organisationId: scope.organisationId, agentId: agent.agentId });
  }
  // A reused key can refer to another project; never return an out-of-scope ticket.
  const issue = await readAgentIssue(scope, result.ticketId, agent);
  if (!result.replayed && issue.attachments?.some(file => file.transcriptionStatus === "pending")) startAudioAfterResponse();
  return NextResponse.json({
    issue,
    replayed: result.replayed,
    ...(vettedHold.claim ? { claim: vettedHold.claim } : {}),
    ...(llmStructured ? { llm: await llmJson(scope.organisationId, issue.id, result.replayed, skipLlm, llm.outcome, voice) } : {}),
    // #1653: a replay says so, in the body and a header, so it is never mistaken for a new ticket.
  }, { status: result.status, headers: result.replayed ? { "Idempotent-Replayed": "true" } : undefined });
}

/**
 * #llm-budget: the LLM call for `POST /api/v1/issues/llm-structured`. Anything but a write-up (or a body already in the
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
    const message = "Ziki's LLM couldn't write this ticket up, so nothing was created. Retry, or file it as written with POST /api/v1/issues.";
    throw new IssueApiError(502, message, {
      error: "llm_structuring_failed",
      message,
      usage: outcome.usage ? usageJson(outcome.usage) : null,
      budget: budgetJson(outcome.budget),
    });
  }
  const message = "Ziki's LLM is not available on this server right now, so nothing was created. File it as written with POST /api/v1/issues.";
  throw new IssueApiError(503, message, { error: "llm_unavailable", message });
}

function usageJson(usage: { model: string; inputTokens: number; outputTokens: number; costMicroUsd: number }) {
  return { model: usage.model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, costUsd: microToUsd(usage.costMicroUsd) };
}

/** The `llm` block of an LLM-structured create: what the LLM did, what it cost and what is left today. */
async function llmJson(
  organisationId: string,
  bugId: string,
  replayed: boolean,
  skipped: "marketing_track" | "security_finding" | null,
  outcome: StructuringOutcome | null,
  voice: boolean,
) {
  const budget = budgetJson(await llmBudgetFor(organisationId));
  if (replayed) {
    // A replay made no call: report the one that wrote the ticket, if one did.
    const row = await prisma.llmUsage.findFirst({
      where: { organisationId, bugId, status: "settled", purpose: STRUCTURING_PURPOSE },
      orderBy: { createdAt: "asc" },
      select: { model: true, inputTokens: true, outputTokens: true, costMicroUsd: true },
    });
    // The returned speech cost belongs to the original recording(s), never to this replay.
    const speech = voice ? await prisma.llmUsage.aggregate({
      where: { organisationId, bugId, status: "settled", purpose: "audio_transcription" },
      _sum: { costMicroUsd: true },
    }) : null;
    return {
      structured: Boolean(row), skipped: row ? null : voice ? "voice_report" : "already_structured",
      usage: row ? usageJson(row) : null, charged: false, budget,
      ...(speech ? { transcriptionCostUsd: microToUsd(speech._sum.costMicroUsd ?? 0) } : {}),
    };
  }
  if (voice) return { structured: false, queued: true, usage: null, charged: false, budget };
  if (outcome?.status === "structured") return { structured: true, skipped: null, usage: usageJson(outcome.usage), charged: true, budget };
  return { structured: false, skipped: skipped ?? "already_structured", usage: null, charged: false, budget };
}

/** alreadyVetted and vettedNote go together: a vetted ticket says where it was approved, and a note alone means nothing. */
export function assertVettedFields(input: { alreadyVetted?: boolean; vettedNote?: string }) {
  if (input.alreadyVetted && !input.vettedNote) {
    const message = "Say where it was approved: send a vettedNote with alreadyVetted, for example \"Approved by Mark, sheet row 42\".";
    throw new IssueApiError(400, message, { error: "invalid_request", message, field: "vettedNote" });
  }
  if (input.vettedNote && !input.alreadyVetted) {
    const message = "vettedNote is only for a ticket sent with alreadyVetted: true.";
    throw new IssueApiError(400, message, { error: "invalid_request", message, field: "alreadyVetted" });
  }
}

/** The organisation's type for a Fix or a Feature (lib/work-category.ts `typeForCategory`), or undefined when it has none. */
async function typeIdForKind(organisationId: string, kind: "fix" | "feature"): Promise<string | undefined> {
  const types = await prisma.issueType.findMany({ where: { organisationId }, select: { id: true, name: true } });
  return typeForCategory(kind, types)?.id;
}
