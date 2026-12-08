import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { loadPrompt } from "@/lib/prompts";
import { askZikiLlm } from "@/lib/ziki-llm";

/**
 * #asset-completion: how complete a marketing asset is, 0-100, judged by Ziki's LLM from the asset and the status of
 * its work (prompts/asset-completion.md), charged to the asset's organisation (#llm-budget). A new asset gets its first
 * value when it is made from a request (lib/marketing/request-split.ts); after that the sweep judges it again once its
 * work has moved since it was last judged. A folder isn't judged: it shows the average of its sub-assets.
 */
export const COMPLETION_PURPOSE = "asset_completion";
/** Assets judged per sweep run, so one run can't spend an organisation's day. */
const PER_RUN = 5;
/** Tickets and ideas shown to the model for one asset, newest first. */
const MAX_WORK = 40;

const CompletionSchema = z.object({
  completion: z.number().describe("How complete the asset is now, 0 to 100."),
  note: z.string().describe("Why, in one short sentence."),
});

/** The user message: the asset and its work, one line each. */
export function completionMessage(asset: {
  name: string;
  typeName: string;
  url: string | null;
  work: { kind: "ticket" | "idea"; title: string; status: string; updatedAt: Date }[];
}): string {
  const lines = asset.work.length
    ? asset.work.map((item) => `- ${item.kind === "ticket" ? "Ticket" : "Idea"} (${item.status}): ${item.title}`).join("\n")
    : "- No work yet.";
  return `Asset: ${asset.name}\nType: ${asset.typeName}\nAddress: ${asset.url ?? "none yet"}\n\nIts work:\n${lines}`;
}

/** Judge one asset now and save the result. Returns the new completion, or null when nothing was judged. */
export async function rateAssetCompletion(assetId: string): Promise<number | null> {
  const asset = await prisma.marketingAsset.findUnique({
    where: { id: assetId },
    select: {
      id: true, organisationId: true, name: true, url: true, isFolder: true,
      type: { select: { name: true } },
      bugs: { orderBy: { updatedAt: "desc" }, take: MAX_WORK, select: { title: true, status: true, updatedAt: true } },
      ideas: { where: { status: "open" }, orderBy: { updatedAt: "desc" }, take: MAX_WORK, select: { title: true, status: true, updatedAt: true } },
    },
  });
  if (!asset || asset.isFolder) return null;
  const work = [
    ...asset.bugs.map((bug) => ({ kind: "ticket" as const, title: bug.title, status: bug.status.replace(/_/g, " "), updatedAt: bug.updatedAt })),
    ...asset.ideas.map((idea) => ({ kind: "idea" as const, title: idea.title, status: "proposed", updatedAt: idea.updatedAt })),
  ];
  const outcome = await askZikiLlm({
    actor: { organisationId: asset.organisationId },
    purpose: COMPLETION_PURPOSE,
    label: "asset-completion",
    system: loadPrompt("asset-completion"),
    messages: [{ role: "user", content: completionMessage({ name: asset.name, typeName: asset.type.name, url: asset.url, work }) }],
    schema: CompletionSchema,
    maxTokens: 600,
  });
  if (outcome.status !== "ok") return null;
  const completion = Math.round(Math.min(100, Math.max(0, outcome.value.completion)));
  await prisma.marketingAsset.update({
    where: { id: asset.id },
    data: { completion, completionNote: outcome.value.note.trim().slice(0, 300) || null, completionRatedAt: new Date() },
  });
  return completion;
}

/**
 * Judge again the assets whose work moved since they were last judged (or that were never judged and have work), a
 * few per run. An organisation whose allowance is used up is skipped until tomorrow: the call refuses and nothing is
 * saved.
 */
export async function sweepAssetCompletion(limit = PER_RUN): Promise<{ rated: number; skipped: number }> {
  const due = await prisma.$queryRaw<{ id: string }[]>`
    SELECT a."id" FROM "MarketingAsset" a
    WHERE a."isFolder" = false
      AND EXISTS (
        SELECT 1 FROM "Bug" b
        WHERE b."assetId" = a."id" AND (a."completionRatedAt" IS NULL OR b."updatedAt" > a."completionRatedAt")
      )
    ORDER BY a."updatedAt" DESC
    LIMIT ${limit}
  `;
  let rated = 0;
  let skipped = 0;
  for (const { id } of due) {
    try {
      if ((await rateAssetCompletion(id)) === null) skipped += 1;
      else rated += 1;
    } catch (error) {
      skipped += 1;
      logger.error(`[asset-completion] judging ${id} failed`, error);
    }
  }
  return { rated, skipped };
}
