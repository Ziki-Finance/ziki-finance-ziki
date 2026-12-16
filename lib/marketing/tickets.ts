import type { Prisma } from "@prisma/client";
import { fileVettedTicket } from "@/lib/ticket-review";
import { storeCallFiles, type CallFile } from "@/lib/call-files";
import { isVideoType, withVideoGuidance } from "@/lib/marketing/video";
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
  /** Files the person sent with the request. */
  files?: readonly CallFile[];
  videoRequestKey?: string;
};

export async function fileMarketingTicket(tx: Prisma.TransactionClient, input: MarketingTicketInput) {
  // #note-sections: a Research task says which notes section its findings go in (its asset, by name).
  const asset = await tx.marketingAsset.findUnique({ where: { id: input.assetId }, select: { name: true, isFolder: true, type: { select: { name: true } } } });
  const video = asset && isVideoType(asset.type.name) && !asset.isFolder;
  const guidelines = video ? await tx.projectBrief.findUnique({ where: { projectId: input.projectId }, select: { videoGuidelines: true } }) : null;
  const description = video ? withVideoGuidance(input.description, guidelines?.videoGuidelines) : asset && isResearchType(asset.type.name) ? withResearchNotesLine(input.description, input.projectId, asset.name) : input.description;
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
  if (input.videoRequestKey) await tx.bug.update({ where: { id: ticket.issueId }, data: { videoRequestKey: input.videoRequestKey } });
  await storeCallFiles(tx, input.files ?? [], { uploaderId: input.user.id, organisationId: input.organisationId, bugId: ticket.issueId });
  return ticket;
}
