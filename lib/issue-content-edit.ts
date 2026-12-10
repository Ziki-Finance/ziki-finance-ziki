import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { audit } from "@/lib/agents/audit";
import { publish } from "@/lib/agent-api/events";
import { issueChangePayload, publishWebEvent } from "@/lib/agent-api/web-events";
import { IssueApiError } from "@/lib/agent-api/errors";
import { attachmentIdsInMarkdown, linkAttachments } from "@/lib/attachment-link";
import { resolveOrganisationMentions } from "@/lib/organisation-mentions";
import { checkPostForSecrets } from "@/lib/security/secret-guard";
import { invalidateAfterEdit } from "@/lib/issue-edit";
import { organisationAccessFor } from "@/lib/organisation-access";
import { canEditTicket, formatEditSummary, getChangedEditFields, TICKET_EDIT_ERRORS } from "@/lib/ticket-editing";
import { editBugContentSchema } from "@/lib/validations/issue";
import { parseIssueRef } from "@/lib/issue-ref";

/**
 * Editing a ticket's title and description (#303, #1672), the one path a person's edit in the web app and an agent's
 * `PATCH /api/v1/issues/{id}` both take. The same people may edit: the reporter, or an owner or admin of the
 * organisation; an agent edits as its owner. Every edit keeps the version it replaced (`BugRevision`, with who, the
 * agent if any, and the note), for good, so the ticket's history has every version.
 */

export type EditActor = { kind: "person"; userId: string; role: Parameters<typeof organisationAccessFor>[2] } | { kind: "agent"; agent: AgentContext };

export type EditOutcome =
  | { ok: true; issueId: string; changedFields: ("title" | "description")[]; version: number }
  | { ok: false; status: 403 | 404 | 409 | 422; error: string; message: string; field?: "title" | "description" };

export const agentEditIssueSchema = z
  .object({
    title: z.string().optional(),
    description: z.string().optional(),
    /** Why the ticket is edited: kept with the version. */
    note: z.string().trim().max(500).optional(),
    /** The version the edit is based on (GET /issues/{id}/versions); a 409 when another edit came first. */
    baseVersion: z.number().int().min(1).optional(),
    projectId: z.string().optional(),
  })
  .strict()
  .refine((body) => body.title !== undefined || body.description !== undefined, { message: "Send a title, a description, or both." });

/** The number of versions the ticket has: its original report plus one per edit. */
async function versionCount(bugId: string): Promise<number> {
  return 1 + (await prisma.bugRevision.count({ where: { bugId } }));
}

export async function editIssueContent(input: {
  bugId: string;
  actor: EditActor;
  title?: string;
  description?: string;
  note?: string | null;
  baseVersion?: number;
}): Promise<EditOutcome> {
  const existing = await prisma.bug.findUnique({
    where: { id: input.bugId },
    select: { id: true, title: true, description: true, reporterId: true, organisationId: true, projectId: true, isDeleted: true },
  });
  if (!existing || existing.isDeleted) return { ok: false, status: 404, error: "not_found", message: TICKET_EDIT_ERRORS.notFound };

  const actorUserId = input.actor.kind === "agent" ? input.actor.agent.ownerId : input.actor.userId;
  const actorRole = input.actor.kind === "agent" ? (input.actor.agent.ownerRole ?? null) : input.actor.role;
  const access = await organisationAccessFor(actorUserId, existing.organisationId, actorRole);
  if (!canEditTicket({ actorId: actorUserId, actorRole, membershipRole: access.membershipRole, reporterId: existing.reporterId })) {
    return {
      ok: false,
      status: 403,
      error: "not_allowed",
      message: input.actor.kind === "agent"
        ? "Only the reporter, or an owner or admin of this organisation, can edit this ticket, and an agent edits as its owner."
        : TICKET_EDIT_ERRORS.unauthorized,
    };
  }

  const parsed = editBugContentSchema.safeParse({
    title: input.title ?? existing.title,
    description: input.description ?? existing.description,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path[0] === "title" ? "title" : "description";
    return { ok: false, status: 422, error: "invalid_body", message: issue?.message ?? "Invalid edit.", field };
  }

  const secrets = await checkPostForSecrets({
    organisationId: existing.organisationId,
    actor: input.actor.kind === "agent"
      ? { kind: "agent", agentId: input.actor.agent.agentId, agentName: input.actor.agent.name, ownerId: input.actor.agent.ownerId }
      : { kind: "user", userId: actorUserId },
    source: "issue",
    bugId: existing.id,
    fields: { title: parsed.data.title, description: parsed.data.description },
    noun: "this issue",
  });
  if (!secrets.ok) {
    return { ok: false, status: 422, error: "secret_detected", message: secrets.message, field: secrets.field === "title" ? "title" : "description" };
  }

  const description = await resolveOrganisationMentions(prisma, existing.organisationId, parsed.data.description);
  const changedFields = getChangedEditFields(existing, { title: parsed.data.title, description });
  const note = input.note?.trim() ? input.note.trim().slice(0, 500) : null;

  if (input.baseVersion !== undefined && input.baseVersion !== (await versionCount(existing.id))) {
    return { ok: false, status: 409, error: "version_changed", message: "The ticket was edited since the version you read. Read it again and retry." };
  }
  if (changedFields.length === 0) return { ok: true, issueId: existing.id, changedFields: [], version: await versionCount(existing.id) };

  const agent = input.actor.kind === "agent" ? input.actor.agent : null;
  const version = await prisma.$transaction(async (tx) => {
    // #303: keep the version this edit replaces. Read again under a row lock so two edits at once each store the
    // version they replaced and none goes missing from the history.
    const [previous] = await tx.$queryRaw<{ title: string; description: string }[]>`
      SELECT "title", "description" FROM "Bug" WHERE "id" = ${existing.id} FOR UPDATE`;
    if (input.baseVersion !== undefined && input.baseVersion !== 1 + (await tx.bugRevision.count({ where: { bugId: existing.id } }))) {
      throw new IssueApiError(409, "The ticket was edited since the version you read. Read it again and retry.", {
        error: "version_changed",
        message: "The ticket was edited since the version you read. Read it again and retry.",
      });
    }
    await tx.bugRevision.create({
      data: {
        bugId: existing.id,
        title: previous?.title ?? existing.title,
        description: previous?.description ?? existing.description,
        editedById: actorUserId,
        editedByAgentId: agent?.agentId ?? null,
        note,
      },
    });
    // #867: judgements given before the edit stop counting too.
    await invalidateAfterEdit(tx, existing.id, actorUserId);
    await tx.bug.update({
      where: { id: existing.id },
      data: { title: parsed.data.title, description, updatedAt: new Date() },
    });
    // Images pasted into the edited description (#305); only the editor's own, not-yet-linked uploads are claimed.
    await linkAttachments(tx, { ids: attachmentIdsInMarkdown(description), uploaderId: actorUserId, bugId: existing.id });

    const values = Object.fromEntries(changedFields.map((field) => [field, field === "title" ? parsed.data.title : description]));
    if (agent) {
      await publish(tx, {
        organisationId: existing.organisationId,
        type: "issue.updated",
        actorAgentId: agent.agentId,
        bugId: existing.id,
        payload: { issueId: existing.id, projectId: existing.projectId, changed: changedFields, values, ...(note ? { note } : {}), source: "agent", agentId: agent.agentId },
      });
      await audit(agent, "issue.edited", `bug:${existing.id}`, { fields: changedFields, note }, { bugId: existing.id, db: tx });
    } else {
      await publishWebEvent(tx, { bugId: existing.id, type: "issue.updated", actorUserId, payload: issueChangePayload(values) });
    }
    await tx.bugActivity.create({
      data: {
        bugId: existing.id,
        actorId: actorUserId,
        type: "edited",
        summary: note ? `${formatEditSummary(changedFields)}: ${note}` : formatEditSummary(changedFields),
        metadata: { fields: changedFields, ...(note ? { note } : {}), ...(agent ? { via: "agent", agentId: agent.agentId } : {}) },
      },
    });
    return 1 + (await tx.bugRevision.count({ where: { bugId: existing.id } }));
  });
  return { ok: true, issueId: existing.id, changedFields, version };
}

/** `PATCH /api/v1/issues/{id}`: an agent edits a ticket's title or description, as its owner. */
export async function agentEditIssue(
  agent: AgentContext,
  scope: { organisationId: string; projectId: string },
  issueRef: string,
  raw: unknown,
) {
  const body = agentEditIssueSchema.safeParse(raw);
  if (!body.success) {
    throw new IssueApiError(422, body.error.issues[0]?.message ?? "Invalid body.", { error: "invalid_body", message: body.error.issues[0]?.message ?? "Invalid body." });
  }
  const ref = parseIssueRef(issueRef);
  const bug = await prisma.bug.findFirst({
    where: { ...scope, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
    select: { id: true },
  });
  if (!bug) throw new IssueApiError(404, "Issue not found.", { error: "not_found", message: "Issue not found." });
  const outcome = await editIssueContent({
    bugId: bug.id,
    actor: { kind: "agent", agent },
    title: body.data.title,
    description: body.data.description,
    note: body.data.note,
    baseVersion: body.data.baseVersion,
  });
  if (!outcome.ok) {
    throw new IssueApiError(outcome.status, outcome.message, { error: outcome.error, message: outcome.message, ...(outcome.field ? { field: outcome.field } : {}) });
  }
  return { issueId: outcome.issueId, changedFields: outcome.changedFields, version: outcome.version, edited: outcome.changedFields.length > 0 };
}
