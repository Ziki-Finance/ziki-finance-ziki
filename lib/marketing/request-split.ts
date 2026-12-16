import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { renderPrompt } from "@/lib/prompts";
import { askClaude, ZIKI_LLM_MODEL, type ClaudeMessage } from "@/lib/ai";
import { costMicroUsd, llmBudgetFor, type LlmActor, type LlmBudget } from "@/lib/llm-budget";
import { MARKETING_TRACK } from "@/lib/marketing/track";
import { isVideoType } from "@/lib/marketing/video";
import { fileMarketingTicket } from "@/lib/marketing/tickets";
import { FILE_TRANSACTION, type CallFile } from "@/lib/call-files";
import { uniqueAssetSlug } from "@/lib/marketing/asset-slug";

/**
 * #marketing-request-split: what a person types in the Marketing box, split by Ziki's LLM into assets (the pages,
 * posts and videos marketing keeps) and tasks (the work that makes or improves one asset). Each task becomes a ticket
 * on its asset (lib/marketing/tickets.ts); an asset that doesn't exist yet is created, in a folder when it is one of a
 * family (#asset-folders). The prompt is prompts/marketing-request-split.md. Every call is charged to the
 * organisation's daily allowance (#llm-budget).
 */
export const SPLIT_PURPOSE = "marketing_request_split";
const MAX_OUTPUT_TOKENS = 4000;
/** A typical request with its prompt and assets, in tokens, for telling ahead whether one more request fits today. */
const TYPICAL_INPUT_TOKENS = 12_000;
/** At most this many assets and tasks come from one request, so one message can't flood the lists. */
export const MAX_SPLIT_ASSETS = 12;
export const MAX_SPLIT_TASKS = 16;
/** The existing assets the model is shown, most recently changed first. */
const MAX_KNOWN_ASSETS = 300;

const SplitSchema = z.object({
  reply: z.string().describe("One or two short sentences to the person: what you set up, or one question."),
  assets: z.array(
    z.object({
      key: z.string().describe("A short key for this asset in this answer: a1, a2, ..."),
      existingAssetId: z.string().nullable().describe("The id of the existing asset this is, or null for a new one."),
      name: z.string().describe("The asset's name: the thing itself, short, in title case."),
      typeId: z.string().describe("The id of its marketing type, from the list."),
      isFolder: z.boolean().describe("True for a folder of similar sub-assets."),
      parent: z.string().nullable().describe("A sub-asset's folder: the key of a folder in this answer, or an existing folder's id. Null otherwise."),
      url: z.string().nullable().describe("Its address when the person gave one, else null."),
      completion: z.number().describe("How complete it is now, 0 to 100."),
      completionNote: z.string().describe("Why, in one short sentence."),
    }),
  ),
  tasks: z.array(
    z.object({
      assetKey: z.string().describe("The key of the asset this task makes or improves."),
      title: z.string().describe("What to do, in a few words."),
      description: z.string().describe("What to do and what done looks like, in plain words."),
      rationale: z.string().describe("Why it helps the marketing, in one sentence."),
    }),
  ),
});
export type SplitAnswer = z.infer<typeof SplitSchema>;

export type KnownAsset = {
  id: string;
  /** #asset-slugs: for the link to its page. */
  slug: string;
  name: string;
  typeId: string;
  isFolder: boolean;
  parentId: string | null;
  completion: number | null;
};

/**
 * The asset a request was typed on, from its page's box: every task goes on it, and on a folder, on it or on its
 * sub-assets, new ones included (#asset-folders: a folder "can be added to").
 */
export type SplitFocus = { id: string; name: string; typeId: string; isFolder: boolean; completion: number | null };

export type SplitContext = {
  organisationId: string;
  projectId: string;
  projectName: string;
  siteUrl: string;
  types: { id: string; name: string }[];
  assets: KnownAsset[];
  /** Set when the request came from one asset's page. */
  focus?: SplitFocus | null;
};

/** A planned asset: one that exists, or one to create (under a folder of this plan or an existing one). */
export type PlannedAsset = {
  key: string;
  existingId: string | null;
  name: string;
  typeId: string;
  isFolder: boolean;
  parent: { key: string } | { existingId: string } | null;
  url: string | null;
  completion: number;
  completionNote: string;
};
export type PlannedTask = { assetKey: string; title: string; description: string; rationale: string };
export type SplitPlan = { reply: string; assets: PlannedAsset[]; tasks: PlannedTask[] };

const clean = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);
const nameKey = (typeId: string, name: string) => `${typeId}\u0000${name.toLowerCase()}`;

/**
 * The model's answer made safe to act on: only this organisation's types and assets, names of 2 to 80 characters, a
 * folder of the same type as its sub-assets and one level deep, a new asset that has the name of an existing one of
 * its type is that one, and every task on an asset of the plan. Pure, so the rules are tested without the model.
 */
export function planFromAnswer(answer: SplitAnswer, context: Pick<SplitContext, "types" | "assets" | "focus">): SplitPlan {
  const typeIds = new Set(context.types.map((type) => type.id));
  const known = new Map(context.assets.map((asset) => [asset.id, asset]));
  const knownByName = new Map(context.assets.map((asset) => [nameKey(asset.typeId, asset.name), asset]));
  // Keys the model used, to the key the plan keeps (two answers for one asset become one).
  const keyOf = new Map<string, string>();
  const byName = new Map<string, PlannedAsset>();
  const assets: PlannedAsset[] = [];

  for (const raw of answer.assets.slice(0, MAX_SPLIT_ASSETS * 2)) {
    const key = clean(raw.key, 40);
    if (!key || keyOf.has(key)) continue;
    const existing = raw.existingAssetId ? known.get(raw.existingAssetId.trim()) : undefined;
    const typeId = existing?.typeId ?? raw.typeId.trim();
    const name = existing?.name ?? clean(raw.name, 80);
    if (!typeIds.has(typeId) || name.length < 2) continue;
    const same = existing ?? knownByName.get(nameKey(typeId, name));
    const merged = byName.get(nameKey(typeId, same?.name ?? name));
    if (merged) {
      keyOf.set(key, merged.key);
      continue;
    }
    if (assets.length >= MAX_SPLIT_ASSETS) break;
    const completion = Math.round(Math.min(100, Math.max(0, Number.isFinite(raw.completion) ? raw.completion : 0)));
    const planned: PlannedAsset = {
      key,
      existingId: same?.id ?? null,
      name: same?.name ?? name,
      typeId,
      isFolder: same ? same.isFolder : raw.isFolder,
      parent: null,
      url: !same && raw.url && /^https?:\/\/\S+$/i.test(raw.url.trim()) ? raw.url.trim().slice(0, 500) : null,
      // An existing asset keeps its completion unless it has none yet.
      completion: same?.completion ?? completion,
      completionNote: clean(raw.completionNote, 300),
    };
    keyOf.set(key, key);
    byName.set(nameKey(typeId, planned.name), planned);
    assets.push(planned);
  }

  // Folders: a new sub-asset sits in a folder of its own type, one level deep. An existing asset keeps its place.
  const plannedByKey = new Map(assets.map((asset) => [asset.key, asset]));
  answer.assets.forEach((raw) => {
    const asset = plannedByKey.get(keyOf.get(clean(raw.key, 40)) ?? "");
    if (!asset || asset.existingId || asset.isFolder || !raw.parent) return;
    const parentRef = raw.parent.trim();
    const inPlan = plannedByKey.get(keyOf.get(parentRef) ?? "");
    if (inPlan && inPlan.isFolder && inPlan.typeId === asset.typeId && inPlan !== asset) {
      asset.parent = inPlan.existingId ? { existingId: inPlan.existingId } : { key: inPlan.key };
      return;
    }
    const folder = known.get(parentRef);
    if (folder && folder.isFolder && folder.typeId === asset.typeId) asset.parent = { existingId: folder.id };
  });

  const tasks: PlannedTask[] = [];
  for (const raw of answer.tasks) {
    if (tasks.length >= MAX_SPLIT_TASKS) break;
    const assetKey = keyOf.get(clean(raw.assetKey, 40));
    const title = clean(raw.title, 200);
    const description = raw.description.trim().slice(0, 5000);
    if (!assetKey || title.length < 3 || description.length < 10) continue;
    tasks.push({ assetKey, title, description, rationale: clean(raw.rationale, 1000) || title });
  }
  const plan = { reply: answer.reply.trim().slice(0, 1000), assets, tasks };
  return context.focus ? scopeToFocus(plan, context.focus, known) : plan;
}

const FOCUS_KEY = "__focus";

/**
 * A request from one asset's page touches only that asset. On an ordinary asset every task goes on it, whatever the
 * model named. On a folder, a task may also go on one of its sub-assets, or on a new one, which is put in the folder;
 * work on anything else is dropped.
 */
function scopeToFocus(plan: SplitPlan, focus: SplitFocus, known: Map<string, KnownAsset>): SplitPlan {
  const kept = new Map<string, PlannedAsset>();
  for (const asset of plan.assets) {
    if (asset.existingId === focus.id) kept.set(asset.key, asset);
    else if (!focus.isFolder || asset.isFolder || asset.typeId !== focus.typeId) continue;
    else if (asset.existingId) {
      if (known.get(asset.existingId)?.parentId === focus.id) kept.set(asset.key, asset);
    } else kept.set(asset.key, { ...asset, parent: { existingId: focus.id } });
  }
  let focusKey = [...kept.values()].find((asset) => asset.existingId === focus.id)?.key;
  const tasks: PlannedTask[] = [];
  for (const task of plan.tasks) {
    if (kept.has(task.assetKey)) tasks.push(task);
    else if (!focus.isFolder) tasks.push({ ...task, assetKey: (focusKey ??= FOCUS_KEY) });
  }
  if (focusKey === FOCUS_KEY) {
    kept.set(FOCUS_KEY, {
      key: FOCUS_KEY, existingId: focus.id, name: focus.name, typeId: focus.typeId, isFolder: focus.isFolder,
      parent: null, url: null, completion: focus.completion ?? 0, completionNote: "",
    });
  }
  // A new asset left without a task isn't made.
  const used = new Set(tasks.map((task) => task.assetKey));
  return { reply: plan.reply, assets: [...kept.values()].filter((asset) => asset.existingId || used.has(asset.key)), tasks };
}

function focusBlock(context: SplitContext): string {
  const focus = context.focus;
  if (!focus) return "";
  const typeName = context.types.find((type) => type.id === focus.typeId)?.name ?? "?";
  const rules = focus.isFolder
    ? `It is a folder. Every task goes on this folder (key it with existingAssetId ${focus.id}) or on one of its sub-assets. When the person names new members of the family ("add the Porsche 911"), make each a new sub-asset with parent ${focus.id} and the ${typeName} type, with its own task. Make nothing outside this folder.`
    : `Every task goes on this asset (existingAssetId ${focus.id}). Make no other assets.`;
  return `
This request was typed on the page of one asset: ${focus.name} (${focus.id}, ${typeName}). ${rules}
`;
}

function typesBlock(types: SplitContext["types"]): string {
  return types.map((type) => `${type.id}: ${type.name}`).join("\n");
}

function assetsBlock(context: Pick<SplitContext, "types" | "assets">): string {
  if (!context.assets.length) return "None yet.";
  const typeName = new Map(context.types.map((type) => [type.id, type.name]));
  const byId = new Map(context.assets.map((asset) => [asset.id, asset]));
  return context.assets
    .map((asset) => {
      const place = asset.isFolder ? "folder" : asset.parentId ? `in folder ${byId.get(asset.parentId)?.name ?? asset.parentId} (${asset.parentId})` : "-";
      return `${asset.id} | ${asset.name} | ${typeName.get(asset.typeId) ?? "?"} | ${place} | ${asset.completion === null ? "not judged" : `${asset.completion}%`}`;
    })
    .join("\n");
}

/** The system prompt, with the project, its types and its assets. */
export function splitPrompt(context: SplitContext): string {
  return renderPrompt("marketing-request-split", {
    projectName: context.projectName,
    siteUrl: context.siteUrl,
    types: typesBlock(context.types),
    assets: assetsBlock(context),
    focus: focusBlock(context),
  });
}

/** The project's marketing types and the organisation's assets, as the split reads them. */
export async function loadSplitContext(input: {
  organisationId: string;
  projectId: string;
  projectName: string;
  siteUrl: string;
  focus?: SplitFocus | null;
}): Promise<SplitContext> {
  const [types, recent, family] = await Promise.all([
    prisma.issueType.findMany({
      where: { organisationId: input.organisationId, ...MARKETING_TRACK, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.marketingAsset.findMany({
      where: { organisationId: input.organisationId },
      orderBy: { updatedAt: "desc" },
      take: MAX_KNOWN_ASSETS,
      select: { id: true, slug: true, name: true, typeId: true, isFolder: true, parentId: true, completion: true },
    }),
    // The focused asset and its sub-assets are always shown, however many assets there are.
    input.focus
      ? prisma.marketingAsset.findMany({
          where: { organisationId: input.organisationId, OR: [{ id: input.focus.id }, { parentId: input.focus.id }] },
          select: { id: true, slug: true, name: true, typeId: true, isFolder: true, parentId: true, completion: true },
        })
      : Promise.resolve([]),
  ]);
  const assets = [...family, ...recent.filter((asset) => !family.some((row) => row.id === asset.id))];
  return { ...input, types, assets };
}

export type SplitOutcome =
  | { status: "planned"; plan: SplitPlan; budget: LlmBudget; usageId: string }
  | { status: "budget_exhausted"; budget: LlmBudget }
  | { status: "unavailable" }
  | { status: "failed" };

/**
 * Ask Ziki's LLM to split the conversation's last request, charged to `actor`'s organisation. `where` says which
 * Marketing action asked; `requestedAt` is when the person asked.
 */
export async function splitMarketingRequest(
  turns: ClaudeMessage[],
  context: SplitContext,
  actor: LlmActor,
  asked: { where: string; requestedAt: Date },
): Promise<SplitOutcome> {
  if (!context.types.length) return { status: "failed" };
  const outcome = await askClaude({ actor, purpose: SPLIT_PURPOSE, ...asked }, {
    system: splitPrompt(context),
    messages: turns,
    schema: SplitSchema,
    maxTokens: MAX_OUTPUT_TOKENS,
    effort: "medium",
  });
  if (outcome.status === "ok") return { status: "planned", plan: planFromAnswer(outcome.value, context), budget: outcome.budget, usageId: outcome.usageId };
  if (outcome.status === "budget_exhausted") return { status: "budget_exhausted", budget: outcome.budget };
  if (outcome.status === "failed" || outcome.status === "stale") return { status: "failed" };
  return { status: "unavailable" };
}

export type MadeAsset = { id: string; slug: string; name: string; typeName: string; isFolder: boolean; folderName: string | null; created: boolean };
export type MadeTicket = { number: number; title: string; assetId: string; assetName: string };
export type MadeWork = { assets: MadeAsset[]; tickets: MadeTicket[] };

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * The plan's new assets (folders first, so their sub-assets can name them), each keyed as in the plan. An asset that
 * appeared since the plan was made, with the same name and type, is reused.
 */
async function makePlannedAssets(tx: Tx, assets: PlannedAsset[], context: SplitContext, knownName: Map<string, string>) {
  const typeName = new Map(context.types.map((type) => [type.id, type.name]));
  const now = new Date();
  const idOf = new Map<string, string>();
  const made: MadeAsset[] = [];
  const ordered = [...assets].sort((a, b) => Number(b.isFolder) - Number(a.isFolder));
  for (const asset of ordered) {
    if (asset.existingId) {
      idOf.set(asset.key, asset.existingId);
      continue;
    }
    const parentId = asset.parent ? ("key" in asset.parent ? idOf.get(asset.parent.key) ?? null : asset.parent.existingId) : null;
    const found = await tx.marketingAsset.findUnique({ where: { typeId_name: { typeId: asset.typeId, name: asset.name } }, select: { id: true, slug: true } });
    const row = found ?? await tx.marketingAsset.create({
      data: {
        organisationId: context.organisationId,
        typeId: asset.typeId,
        name: asset.name,
        slug: await uniqueAssetSlug(tx, context.organisationId, asset.name),
        url: asset.url,
        isFolder: asset.isFolder,
        parentId,
        completion: asset.completion,
        completionNote: asset.completionNote || null,
        completionRatedAt: now,
      },
      select: { id: true, slug: true },
    });
    idOf.set(asset.key, row.id);
    knownName.set(row.id, asset.name);
    made.push({
      id: row.id,
      slug: row.slug,
      name: asset.name,
      typeName: typeName.get(asset.typeId) ?? "",
      isFolder: asset.isFolder,
      folderName: parentId ? knownName.get(parentId) ?? null : null,
      created: !found,
    });
  }
  return { idOf, made };
}

/** Existing assets of the plan that got work, named in the answer too. */
function existingWithWork(plan: SplitPlan, context: SplitContext, knownName: Map<string, string>, assetIds: string[]): MadeAsset[] {
  const typeName = new Map(context.types.map((type) => [type.id, type.name]));
  return plan.assets
    .filter((asset) => asset.existingId && assetIds.includes(asset.existingId))
    .map((asset) => {
      const known = context.assets.find((row) => row.id === asset.existingId);
      return {
        id: asset.existingId!,
        slug: known?.slug ?? asset.existingId!,
        name: asset.name,
        typeName: typeName.get(asset.typeId) ?? "",
        isFolder: asset.isFolder,
        folderName: known?.parentId ? knownName.get(known.parentId) ?? null : null,
        created: false,
      };
    });
}

/** A retry of a video request returns the existing work, without making new assets or tickets. */
export async function readVideoRequest(db: Pick<Tx, "bug">, context: Pick<SplitContext, "organisationId" | "projectId">, key: string): Promise<MadeWork | null> {
  const rows = await db.bug.findMany({
    where: { organisationId: context.organisationId, projectId: context.projectId, videoRequestKey: key, isDeleted: false, assetId: { not: null } },
    select: { number: true, title: true, asset: { select: { id: true, slug: true, name: true, isFolder: true, type: { select: { name: true } }, parent: { select: { name: true } } } } },
    orderBy: { number: "asc" },
  });
  const assets = new Map<string, MadeAsset>();
  const tickets: MadeTicket[] = [];
  for (const row of rows) {
    const asset = row.asset;
    if (!asset) continue;
    assets.set(asset.id, { id: asset.id, slug: asset.slug, name: asset.name, typeName: asset.type.name, isFolder: asset.isFolder, folderName: asset.parent?.name ?? null, created: false });
    tickets.push({ number: row.number, title: row.title, assetId: asset.id, assetName: asset.name });
  }
  return tickets.length ? { assets: [...assets.values()], tickets } : null;
}

/**
 * Create what a plan says, in one transaction: the new assets, then a ticket per task, on its asset.
 */
export async function applySplitPlan(
  plan: SplitPlan,
  context: SplitContext,
  user: { id: string; name: string | null },
  /** Files sent with the request: they go on its first ticket. */
  files: readonly CallFile[] = [],
  videoRequestKey?: string,
): Promise<MadeWork> {
  const knownName = new Map(context.assets.map((asset) => [asset.id, asset.name]));
  const videoTypes = new Set(context.types.filter((type) => isVideoType(type.name)).map((type) => type.id));
  const planned = new Map(plan.assets.map((asset) => [asset.key, asset]));
  const videoWork = plan.tasks.some((task) => {
    const asset = planned.get(task.assetKey);
    return asset && !asset.isFolder && videoTypes.has(asset.typeId);
  });
  const requestKey = videoWork ? videoRequestKey : undefined;
  return prisma.$transaction(async (tx) => {
    if (requestKey) {
      // Serialize retries of the same request, including requests arriving while the first is being filed.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${requestKey}, 0))::text`;
      const replay = await readVideoRequest(tx, context, requestKey);
      if (replay) return replay;
    }
    const { idOf, made } = await makePlannedAssets(tx, plan.assets, context, knownName);
    const tickets: MadeTicket[] = [];
    for (const task of plan.tasks) {
      const asset = planned.get(task.assetKey);
      const assetId = idOf.get(task.assetKey);
      if (!asset || !assetId) continue;
      const ticket = await fileMarketingTicket(tx, {
        organisationId: context.organisationId,
        projectId: context.projectId,
        user,
        typeId: asset.typeId,
        assetId,
        title: task.title,
        description: task.description,
        rationale: task.rationale,
        files: tickets.length === 0 ? files : [],
        videoRequestKey: requestKey,
      });
      tickets.push({ number: ticket.issueNumber, title: task.title, assetId, assetName: asset.name });
    }
    made.push(...existingWithWork(plan, context, knownName, tickets.map((ticket) => ticket.assetId)));
    return { assets: made, tickets };
  }, FILE_TRANSACTION);
}

/**
 * #asset-as-task: an asset that is really a task ("Add testimonials" filed as an asset). The plan, from the split of
 * its name and work, says which asset the task belongs on. When the wrong asset has no work yet, the plan's tasks are
 * filed as usual; when it has, that work (its tickets) moves to the plan's first task's asset instead, so
 * nothing is filed twice. Then the wrong asset is removed. One transaction. Null when the plan has no task to go by.
 */
export async function applyAssetAsTask(
  plan: SplitPlan,
  context: SplitContext,
  user: { id: string; name: string | null },
  wrong: { id: string; name: string; typeId: string; hasWork: boolean },
): Promise<(MadeWork & { targetId: string }) | null> {
  const first = plan.tasks[0];
  const target = first ? plan.assets.find((asset) => asset.key === first.assetKey) : undefined;
  // Back on the wrong asset (by id, or by its name and type, which would find it again): nothing to do.
  if (!first || !target || target.existingId === wrong.id || nameKey(target.typeId, target.name) === nameKey(wrong.typeId, wrong.name)) return null;
  if (plan.assets.some((asset) => !asset.existingId && nameKey(asset.typeId, asset.name) === nameKey(wrong.typeId, wrong.name))) return null;
  if (!wrong.hasWork) {
    const made = await applySplitPlan(plan, context, user);
    const targetId = made.tickets[0]?.assetId;
    if (!targetId) return null;
    await prisma.marketingAsset.deleteMany({ where: { id: wrong.id, organisationId: context.organisationId } });
    return { ...made, targetId };
  }
  const knownName = new Map(context.assets.map((asset) => [asset.id, asset.name]));
  // Only the target and, when it is new, its new folder are made: the work comes from the wrong asset.
  const keep = new Set([target.key]);
  if (target.parent && "key" in target.parent) keep.add(target.parent.key);
  return prisma.$transaction(async (tx) => {
    const { idOf, made } = await makePlannedAssets(tx, plan.assets.filter((asset) => keep.has(asset.key)), context, knownName);
    const targetId = idOf.get(target.key)!;
    const where = { assetId: wrong.id, organisationId: context.organisationId };
    const moved = await tx.bug.findMany({ where, select: { number: true, title: true } });
    await tx.bug.updateMany({ where, data: { assetId: targetId, typeId: target.typeId } });
    await tx.marketingAsset.deleteMany({ where: { id: wrong.id, organisationId: context.organisationId } });
    const tickets = moved.map((bug) => ({ number: bug.number, title: bug.title, assetId: targetId, assetName: target.name }));
    made.push(...existingWithWork(plan, context, knownName, [targetId]));
    return { assets: made, tickets, targetId };
  }, { timeout: 30_000 });
}

/**
 * Whether the organisation's allowance today is too low for another request (#llm-budget), so the page can say so
 * before anyone types: what is left is less than a request's worst case. False when no allowance is set (then the
 * request says why it can't run).
 */
export async function marketingQuotaLow(organisationId: string): Promise<{ low: boolean; plan: "free" | "paid" }> {
  const [budget, rate] = await Promise.all([
    llmBudgetFor(organisationId),
    prisma.llmModelRate.findUnique({ where: { model: ZIKI_LLM_MODEL } }),
  ]);
  if (!budget.configured || !rate) return { low: false, plan: budget.plan };
  const worstCase = costMicroUsd(rate, { inputTokens: TYPICAL_INPUT_TOKENS, outputTokens: MAX_OUTPUT_TOKENS });
  return { low: budget.remainingMicroUsd < worstCase, plan: budget.plan };
}
