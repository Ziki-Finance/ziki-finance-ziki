"use server";

import { checkPostForSecrets } from "@/lib/security/secret-guard";
import { createHash } from "node:crypto";
import { z } from "zod";
import { canSeeType, categoryViewerFor } from "@/lib/category-access";
import { isVideoType, VIDEO_DURATIONS, VIDEO_PROMPT_MAX, VIDEO_RATIOS } from "@/lib/marketing/video";
import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { projectLinksSchema } from "@/app/(app)/projects/validation";
import { IssueApiError } from "@/lib/agent-api/errors";
import { createMarketingAsset, updateMarketingAsset } from "@/lib/marketing/assets";
import { applyAssetAsTask, applySplitPlan, loadSplitContext, readVideoRequest, splitMarketingRequest } from "@/lib/marketing/request-split";
import { MARKETING_REQUEST_MAX, type MarketingRequestAnswer, type MarketingTurn } from "@/lib/marketing/request-split-shared";
import { llmBudgetExhaustedMessage } from "@/lib/llm-budget";
import { planHref } from "@/lib/plans";
import { issuePath } from "@/lib/issue-ref";
import { callFileMessage, webCallFiles } from "@/lib/web-call-files";
import { prisma } from "@/lib/prisma";
import { marketingAssetPath, marketingPath, type ProjectRef } from "@/lib/project-paths";
import { requireProject } from "@/lib/project-route";
import { checkRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";

export type MarketingSiteResult = { error?: string; ok?: boolean };

const siteSchema = projectLinksSchema.pick({ siteUrl: true });

/**
 * The Marketing home's first step (#marketing-home): the website to improve the
 * marketing for. It is the project's site link, the same one Project settings
 * and the panel above the issue list set, so it has their rule: organisation
 * any project member for now, validated the same way, recorded in the audit log.
 */
export async function saveMarketingSiteAction(
  slug: ProjectRef,
  _previous: MarketingSiteResult | undefined,
  formData: FormData,
): Promise<MarketingSiteResult> {
  const [org, projectSlug] = slug.split("/");
  const context = await requireProject(org, projectSlug);

  const parsed = siteSchema.safeParse({ siteUrl: formData.get("siteUrl") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the address." };
  const siteUrl = parsed.data.siteUrl;
  if (!siteUrl) return { error: "Enter your website's address." };

  // The marketing site (#marketing-url): apart from the app's address, which it also becomes when that isn't set yet.
  const project = await prisma.project.findUnique({ where: { id: context.project.id }, select: { siteUrl: true, marketingUrl: true } });
  if (project?.marketingUrl !== siteUrl) {
    await prisma.$transaction(async (tx) => {
      await tx.project.update({ where: { id: context.project.id }, data: { marketingUrl: siteUrl, ...(project?.siteUrl ? {} : { siteUrl }) } });
      await tx.projectAuditEvent.create({
        data: {
          organisationId: context.organisationId,
          projectId: context.project.id,
          actorUserId: context.user.id,
          action: "settings.updated",
          changes: { marketingUrl: { from: project?.marketingUrl ?? null, to: siteUrl }, ...(project?.siteUrl ? {} : { siteUrl: { from: null, to: siteUrl } }) } as Prisma.InputJsonValue,
        },
      });
    });
  }
  revalidatePath(marketingPath(slug));
  return { ok: true };
}

/** Requests one person may send the Marketing box in an hour. */
const REQUEST_RATE_LIMIT = { max: 60, windowMs: 60 * 60 * 1000 };
/** Most turns of the conversation sent with a request. */
const HISTORY_MAX = 12;

/** Well-formed turns only, trimmed to the limits, starting with the person and ending with them. */
function cleanTurns(history: unknown): MarketingTurn[] {
  if (!Array.isArray(history)) return [];
  const turns = history
    .filter((turn): turn is MarketingTurn =>
      typeof turn === "object" && turn !== null &&
      ((turn as MarketingTurn).role === "user" || (turn as MarketingTurn).role === "assistant") &&
      typeof (turn as MarketingTurn).text === "string")
    .map((turn) => ({ role: turn.role, text: turn.text.trim().slice(0, MARKETING_REQUEST_MAX) }))
    .filter((turn) => turn.text)
    .slice(-HISTORY_MAX);
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

/** Scoped to the requester and project; a client retry keeps its original request id. */
function videoRequestKey(projectId: string, userId: string, requestId: unknown, fallback: unknown): string {
  const nonce = typeof requestId === "string" && z.uuid().safeParse(requestId).success ? requestId : fallback;
  return createHash("sha256").update(JSON.stringify([projectId, userId, nonce])).digest("hex");
}

function madeAnswer(slug: ProjectRef, made: Awaited<ReturnType<typeof applySplitPlan>>, reply: string): MarketingRequestAnswer {
  return { ok: true, reply, assets: made.assets.map((asset) => ({ ...asset, href: marketingAssetPath(slug, asset.slug) })), tickets: made.tickets.map((ticket) => ({ number: ticket.number, title: ticket.title, assetName: ticket.assetName, href: issuePath(slug, ticket.number) })) };
}

/**
 * The Marketing box (#marketing-request-split): Ziki's LLM splits the request into assets and the tasks that make or
 * improve them, and they are made at once: new assets in the assets list, each task a ticket on its asset
 * (#marketing-tickets). Charged to the organisation's daily LLM allowance (#llm-budget); when it is used up nothing is
 * made and the person is pointed to the plans. Any project member, once the project has its website.
 */
export async function sendMarketingRequestAction(
  slug: ProjectRef,
  history: unknown,
  attached: unknown = [],
  /** Sent from one asset's page: the request's tasks all go on that asset, or into it when it is a folder. */
  assetId: unknown = null,
  requestId: unknown = null,
): Promise<MarketingRequestAnswer> {
  const requestedAt = new Date();
  const [org, projectSlug] = slug.split("/");
  const context = await requireProject(org, projectSlug);

  const turns = cleanTurns(history);
  if (turns.at(-1)?.role !== "user") return { ok: false, error: "Say what you want done first." };

  const project = await prisma.project.findUnique({ where: { id: context.project.id }, select: { name: true, siteUrl: true, marketingUrl: true } });
  // The marketing site (#marketing-url), else the app's own address.
  const site = project?.marketingUrl ?? project?.siteUrl;
  if (!project || !site) return { ok: false, error: "Add the project's website first." };

  const limit = checkRateLimit(`marketing-request:${context.user.id}`, REQUEST_RATE_LIMIT);
  if (!limit.allowed) return { ok: false, error: RATE_LIMIT_MESSAGE };

  const sent = await webCallFiles(Array.isArray(attached) ? attached : [], { organisationId: context.organisationId, projectId: context.project.id, userId: context.user.id, source: "issue" });
  if (sent.error !== undefined) return { ok: false, error: sent.error };

  const focus = typeof assetId === "string" && assetId
    ? await prisma.marketingAsset.findFirst({
        where: { id: assetId, organisationId: context.organisationId },
        select: { id: true, slug: true, name: true, typeId: true, isFolder: true, completion: true },
      })
    : null;
  if (typeof assetId === "string" && assetId && !focus) return { ok: false, error: "That asset is gone. Reload the page." };
  const key = videoRequestKey(context.project.id, context.user.id, requestId, { turns, assetId, files: sent.files.map((file) => file.digest) });
  const replay = await readVideoRequest(prisma, { organisationId: context.organisationId, projectId: context.project.id }, key);
  if (replay) return madeAnswer(slug, replay, "Your video work is already filed.");
  const split = await loadSplitContext({ organisationId: context.organisationId, projectId: context.project.id, projectName: project.name, siteUrl: site, focus });
  if (!split.types.length) return { ok: false, error: "This organisation has no marketing types yet. An owner or admin can add them in Marketing settings." };

  const outcome = await splitMarketingRequest(
    turns.map((turn) => ({ role: turn.role, content: turn.text })),
    split,
    { organisationId: context.organisationId, userId: context.user.id },
    { where: "marketing.request-split", requestedAt },
  );
  if (outcome.status === "budget_exhausted") {
    return { ok: false, error: llmBudgetExhaustedMessage(), quota: { upgradeHref: planHref(org) } };
  }
  if (outcome.status === "unavailable") return { ok: false, error: "Ziki's LLM isn't available on this server right now, so nothing was made." };
  if (outcome.status === "failed") return { ok: false, error: "Ziki's LLM couldn't work out what to make of that. Try again, or put it another way." };

  let made: Awaited<ReturnType<typeof applySplitPlan>>;
  try {
    made = await applySplitPlan(outcome.plan, split, { id: context.user.id, name: context.user.name ?? null }, sent.files, key);
  } catch (error) {
    return { ok: false, error: callFileMessage(error) };
  }
  if (made.assets.length || made.tickets.length) {
    revalidatePath(marketingPath(slug));
    revalidatePath(`/${org}/marketing`);
    if (focus) revalidatePath(marketingAssetPath(slug, focus.slug));
  }
  return madeAnswer(slug, made, outcome.plan.reply);
}

const studioRequestSchema = z.object({
  prompt: z.string().trim().min(10, "Describe the video in at least 10 characters.").max(VIDEO_PROMPT_MAX),
  ratio: z.enum(VIDEO_RATIOS),
  seconds: z.number().refine((seconds) => VIDEO_DURATIONS.some((value) => value === seconds), "Choose a supported video length."),
  requestId: z.uuid(),
});

/** File a video from the studio on its existing asset, through the same filing and replay path as Marketing chat.
 * There is no Ziki model call here: the claim holder generates the real video and delivers it on the task. */
export async function requestVideoAction(slug: ProjectRef, assetId: string, raw: unknown, attached: unknown = []): Promise<MarketingRequestAnswer> {
  const [org, projectSlug] = slug.split("/");
  const context = await requireProject(org, projectSlug);
  const parsed = studioRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the video request." };
  if (!checkRateLimit(`marketing-request:${context.user.id}`, REQUEST_RATE_LIMIT).allowed) return { ok: false, error: RATE_LIMIT_MESSAGE };
  const asset = await prisma.marketingAsset.findFirst({
    where: { id: assetId, organisationId: context.organisationId, isFolder: false, type: { isActive: true, track: "marketing" } },
    select: { id: true, slug: true, name: true, typeId: true, isFolder: true, completion: true, parentId: true, type: { select: { name: true } } },
  });
  if (!asset || !isVideoType(asset.type.name) || !canSeeType(await categoryViewerFor(context.user, context.organisationId), asset.typeId)) return { ok: false, error: "That video asset is unavailable." };
  const key = videoRequestKey(context.project.id, context.user.id, parsed.data.requestId, null);
  const scope = { organisationId: context.organisationId, projectId: context.project.id };
  const replay = await readVideoRequest(prisma, scope, key);
  if (replay) return madeAnswer(slug, replay, "Your video task is already filed.");
  const sent = await webCallFiles(Array.isArray(attached) ? attached : [], { ...scope, userId: context.user.id, source: "issue" });
  if (sent.error !== undefined) return { ok: false, error: sent.error };
  const secrets = await checkPostForSecrets({ ...scope, actor: { kind: "user", userId: context.user.id }, source: "marketing.video-request", fields: { prompt: parsed.data.prompt }, noun: "this video request" });
  if (!secrets.ok) return { ok: false, error: secrets.message };
  const video = parsed.data;
  const title = `Generate ${asset.name}`;
  try {
    const made = await applySplitPlan({
      reply: "Video task filed. An agent will generate and deliver the finished video.",
      assets: [{ key: "video", existingId: asset.id, name: asset.name, typeId: asset.typeId, isFolder: false, parent: null, url: null, completion: asset.completion ?? 0, completionNote: "" }],
      tasks: [{ assetKey: "video", title, rationale: `Create a marketing video for ${asset.name} as requested.`, description: `Create and deliver the actual finished video for ${asset.name}.\n\n${video.prompt}\n\nDuration: ${video.seconds} seconds. Aspect ratio: ${video.ratio}.` }],
    }, { ...scope, projectName: context.project.name, siteUrl: "", types: [{ id: asset.typeId, name: asset.type.name }], assets: [asset] }, { id: context.user.id, name: context.user.name ?? null }, sent.files, key);
    revalidatePath(marketingAssetPath(slug, asset.slug));
    revalidatePath(marketingPath(slug));
    return madeAnswer(slug, made, "Video task filed. An agent will generate and deliver the finished video.");
  } catch (error) {
    return { ok: false, error: callFileMessage(error) };
  }
}

export type AssetAsTaskResult = { ok: false; error: string; quota?: { upgradeHref: string } };

/**
 * "Process as task" on an asset's page (#asset-as-task): the asset is really a task, so Ziki's LLM files it on the
 * asset it belongs to (an existing one, or a new one it makes), any work already on it moves there, and the wrong asset
 * is removed. Then the page goes to that asset. Charged to the daily allowance like the box. Not for a folder that
 * holds sub-assets.
 */
export async function processAssetAsTaskAction(slug: ProjectRef, assetId: string): Promise<AssetAsTaskResult> {
  const requestedAt = new Date();
  const [org, projectSlug] = slug.split("/");
  const context = await requireProject(org, projectSlug);
  const project = await prisma.project.findUnique({ where: { id: context.project.id }, select: { name: true, siteUrl: true, marketingUrl: true } });
  const site = project?.marketingUrl ?? project?.siteUrl;
  if (!project || !site) return { ok: false, error: "Add the project's website first." };

  const asset = await prisma.marketingAsset.findFirst({
    where: { id: assetId, organisationId: context.organisationId },
    select: {
      id: true,
      name: true,
      typeId: true,
      url: true,
      parent: { select: { name: true } },
      type: { select: { name: true } },
      _count: { select: { children: true } },
      bugs: { orderBy: { createdAt: "asc" }, take: 8, select: { title: true, description: true } },
    },
  });
  if (!asset) return { ok: false, error: "That asset is gone. Reload the page." };
  if (asset._count.children) return { ok: false, error: "This folder holds sub-assets, so it can't become a task. Move or remove them first." };

  const limit = checkRateLimit(`marketing-request:${context.user.id}`, REQUEST_RATE_LIMIT);
  if (!limit.allowed) return { ok: false, error: RATE_LIMIT_MESSAGE };

  const split = await loadSplitContext({ organisationId: context.organisationId, projectId: context.project.id, projectName: project.name, siteUrl: site });
  if (!split.types.length) return { ok: false, error: "This organisation has no marketing types yet. An owner or admin can add them in Marketing settings." };
  // The wrong asset isn't one to file on.
  split.assets = split.assets.filter((known) => known.id !== asset.id);

  const work = asset.bugs.map((bug) => `- ${bug.title}: ${bug.description.replace(/\s+/g, " ").slice(0, 300)}`).join("\n");
  const request = [
    `"${asset.name}" was added as an asset (${asset.type.name}${asset.parent ? `, in ${asset.parent.name}` : ""}), but it is a task, not an asset.`,
    "File it as one task on the asset it is work on: an existing asset if one fits, else a new one. Don't make an asset named after the task.",
    asset.url ? `Its address: ${asset.url}` : "",
    work ? `The work already on it:\n${work}` : "",
  ].filter(Boolean).join("\n");

  const outcome = await splitMarketingRequest(
    [{ role: "user", content: request }],
    split,
    { organisationId: context.organisationId, userId: context.user.id },
    { where: "marketing.asset-as-task", requestedAt },
  );
  if (outcome.status === "budget_exhausted") return { ok: false, error: llmBudgetExhaustedMessage(), quota: { upgradeHref: planHref(org) } };
  if (outcome.status === "unavailable") return { ok: false, error: "Ziki's LLM isn't available on this server right now, so nothing changed." };
  if (outcome.status === "failed") return { ok: false, error: "Ziki's LLM couldn't work out where this task goes. Try again." };

  const hasWork = asset.bugs.length > 0;
  const made = await applyAssetAsTask(outcome.plan, split, { id: context.user.id, name: context.user.name ?? null }, { id: asset.id, name: asset.name, typeId: asset.typeId, hasWork });
  if (!made) return { ok: false, error: outcome.plan.reply || "Ziki couldn't tell which asset this task belongs on, so nothing changed." };

  revalidatePath(marketingPath(slug));
  revalidatePath(`/${org}/marketing`);
  const target = await prisma.marketingAsset.findUnique({ where: { id: made.targetId }, select: { slug: true } });
  redirect(target ? marketingAssetPath(slug, target.slug) : marketingPath(slug));
}

export type MarketingAssetResult = { error?: string; ok?: boolean };

/**
 * Add an asset to a marketing type (#marketing-assets): a landing page such as About Us, a video, a post series.
 * Work is then filed on it. The same rules as the agent route (lib/marketing/assets.ts).
 */
export async function createMarketingAssetAction(
  slug: ProjectRef,
  typeId: string,
  _previous: MarketingAssetResult | undefined,
  formData: FormData,
): Promise<MarketingAssetResult> {
  const [org, projectSlug] = slug.split("/");
  const context = await requireProject(org, projectSlug);
  try {
    await createMarketingAsset(context.organisationId, { name: String(formData.get("name") ?? ""), typeId });
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    throw error;
  }
  revalidatePath(marketingPath(slug));
  return { ok: true };
}

/** Set or clear an asset's address (#marketing-assets), from its page. The same rules as the agent route. */
export async function updateMarketingAssetUrlAction(
  slug: ProjectRef,
  assetId: string,
  _previous: MarketingAssetResult | undefined,
  formData: FormData,
): Promise<MarketingAssetResult> {
  const [org, projectSlug] = slug.split("/");
  const context = await requireProject(org, projectSlug);
  let saved: { slug: string };
  try {
    saved = await updateMarketingAsset(context.organisationId, assetId, { url: String(formData.get("url") ?? "") });
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    throw error;
  }
  revalidatePath(marketingAssetPath(slug, saved.slug));
  return { ok: true };
}

/** Rate an asset from its page (#asset-score): a score 0-100 and why. The same rules as the agent route. */
export async function rateMarketingAssetAction(
  slug: ProjectRef,
  assetId: string,
  _previous: MarketingAssetResult | undefined,
  formData: FormData,
): Promise<MarketingAssetResult> {
  const [org, projectSlug] = slug.split("/");
  const context = await requireProject(org, projectSlug);
  // People rate out of 10 (#asset-score keeps 0-100): 8.2 is stored as 82.
  const raw = String(formData.get("score") ?? "").trim();
  const tenths = raw === "" ? null : Number(raw);
  if (tenths !== null && (!Number.isFinite(tenths) || tenths < 0 || tenths > 10)) return { error: "Give a quality from 0 to 10." };
  const score = tenths === null ? null : Math.round(tenths * 10);
  let saved: { slug: string };
  try {
    saved = await updateMarketingAsset(context.organisationId, assetId, { score, scoreNote: String(formData.get("scoreNote") ?? "") });
  } catch (error) {
    if (error instanceof IssueApiError) return { error: error.message };
    throw error;
  }
  revalidatePath(marketingAssetPath(slug, saved.slug));
  revalidatePath(marketingPath(slug));
  return { ok: true };
}
