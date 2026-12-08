import type { Prisma, PrismaClient } from "@prisma/client";
import { feedbackPath, marketingPath, type ProjectRef } from "@/lib/project-paths";
import { MARKETING_TRACK, PRODUCT_TRACK } from "@/lib/marketing/track";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Whether a project is all marketing (#marketing-home): it has marketing work
 * and no product work, like Ziki's Marketing project. Work is its tickets, those
 * still in Feedback included (#one-ticket). A product project that also has a
 * few marketing tasks is not one.
 */
export async function isMarketingProject(db: Db, projectId: string): Promise<boolean> {
  const marketing = { projectId, isDeleted: false, ...MARKETING_TRACK };
  const product = { projectId, isDeleted: false, ...PRODUCT_TRACK };
  const [marketingTicket, productTicket] = await Promise.all([
    db.bug.findFirst({ where: marketing, select: { id: true } }),
    db.bug.findFirst({ where: product, select: { id: true } }),
  ]);
  return Boolean(marketingTicket) && !productTicket;
}

/** Where a project opens (`/<org>/<project>`): its Marketing tab when it is all marketing, else its Feedback. */
export async function projectHomePath(db: Db, projectId: string, ref: ProjectRef): Promise<string> {
  return (await isMarketingProject(db, projectId)) ? marketingPath(ref) : feedbackPath(ref);
}
