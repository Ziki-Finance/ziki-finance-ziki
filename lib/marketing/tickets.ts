import type { Prisma } from "@prisma/client";
import { convertClientVettedIdea } from "@/lib/agent-api/idea-decisions";
import { publish } from "@/lib/agent-api/events";
import { linkAttachments } from "@/lib/attachment-link";

/**
 * Marketing work a person files starts as a ticket (#marketing-tickets), not an idea waiting for review: the idea is
 * created and converted in the same transaction, vetted by the person who asked, so it is Open for agents at once. It
 * sits on its asset (#marketing-assets), which it helps to make or improve.
 */
export const MARKETING_TICKET_NOTE = "Filed in Marketing: marketing work starts as a ticket.";

export type MarketingTicketInput = {
  organisationId: string;
  projectId: string;
  user: { id: string; name: string | null };
  typeId: string;
  assetId: string;
  title: string;
  description: string;
  rationale: string;
  /** Files the person attached, uploaded by them and not on anything yet. */
  attachmentIds?: string[];
};

export async function fileMarketingTicket(tx: Prisma.TransactionClient, input: MarketingTicketInput) {
  const scope = { organisationId: input.organisationId, projectId: input.projectId };
  const idea = await tx.idea.create({
    data: {
      ...scope,
      beneficiaryUserId: input.user.id,
      reporterId: input.user.id,
      title: input.title,
      description: input.description,
      track: "marketing",
      rationale: input.rationale,
      typeId: input.typeId,
      assetId: input.assetId,
    },
    select: { id: true, number: true },
  });
  if (input.attachmentIds?.length) await linkAttachments(tx, { ids: input.attachmentIds, uploaderId: input.user.id, ideaId: idea.id });
  await publish(tx, {
    organisationId: input.organisationId,
    type: "idea.created",
    projectId: input.projectId,
    payload: {
      ideaId: idea.id,
      ideaNumber: idea.number,
      projectId: input.projectId,
      reporterId: input.user.id,
      beneficiaryUserId: input.user.id,
      actor: { kind: "user", id: input.user.id, name: input.user.name },
    },
  });
  return convertClientVettedIdea(tx, scope, idea.id, input.user.id, MARKETING_TICKET_NOTE);
}
