import type { Prisma } from "@prisma/client";
import { fileVettedTicket } from "@/lib/ticket-review";
import { linkAttachments } from "@/lib/attachment-link";
import { isResearchType, withResearchNotesLine } from "@/lib/marketing/research";

/**
 * Marketing work a person files starts as a ticket (#marketing-tickets), not waiting for review: it is filed Open,
 * vetted by the person who asked, so agents may take it at once. It sits on its asset (#marketing-assets), which it
 * helps to make or improve.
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
  // #note-sections: a Research task says which notes section its findings go in (its asset, by name).
  const asset = await tx.marketingAsset.findUnique({ where: { id: input.assetId }, select: { name: true, type: { select: { name: true } } } });
  const description = asset && isResearchType(asset.type.name) ? withResearchNotesLine(input.description, input.projectId, asset.name) : input.description;
  const ticket = await fileVettedTicket(tx, {
    organisationId: input.organisationId,
    projectId: input.projectId,
    userId: input.user.id,
    userName: input.user.name,
    note: MARKETING_TICKET_NOTE,
    title: input.title,
    description,
    track: "marketing",
    rationale: input.rationale,
    typeId: input.typeId,
    assetId: input.assetId,
  });
  if (input.attachmentIds?.length) await linkAttachments(tx, { ids: input.attachmentIds, uploaderId: input.user.id, bugId: ticket.issueId });
  return ticket;
}
