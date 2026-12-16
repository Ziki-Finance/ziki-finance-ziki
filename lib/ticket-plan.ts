import "server-only";
import { createHash } from "node:crypto";
import { designFields, designReviewOf, type DesignReview } from "@/lib/design-review";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { askClaude, type ClaudeMessage } from "@/lib/ai";
import { FILE_TRANSACTION, storeCallFiles, type CallFile } from "@/lib/call-files";
import { logger } from "@/lib/logger";
import { designArrows, designFeedback, type DesignFeedback } from "@/lib/plan-design";

/**
 * #1713: a ticket's plan and its chat. Whatever is typed in the ticket's chat goes to Ziki's LLM, which decides
 * whether it is a comment (posted to Comments as typed) or a plan (the ticket's plan, or the next version of it, with
 * any pasted images as its designs). A ticket has one plan at a time, in the Plan tab, and its text is a timeline of
 * versions never changed once written: every edit adds one. People approve its current version with a thumbs up.
 * Discarding takes the whole plan to Activity, where it can be restored.
 */

export const PLAN_MAX = 20_000;
export const CHAT_MESSAGE_MAX = 5_000;

export type PlanDesign = { id: string; filename: string; contentType: string; url: string };

/** One version of a plan, as it was written. */
export type PlanVersionView = { number: number; body: string; authorName: string; agentName: string | null; createdAt: Date; designs: PlanDesign[] };

export type TicketPlanView = {
  designReview?: DesignReview | null;
  id: string;
  /** The plan as it is: its newest version. */
  version: number;
  body: string;
  authorName: string;
  agentName: string | null;
  updatedAt: Date;
  designs: PlanDesign[];
  /** Who started it, and when. */
  startedBy: string;
  createdAt: Date;
  /** Every version, newest first; the first is the plan as it is. */
  versions: PlanVersionView[];
  /** Approvals of the current version. */
  /** A guest approves from the plan's public page with a name (`userId` null). */
  approvals: { userId: string | null; name: string; guest: boolean; at: Date }[];
  /** Set on a discarded plan: when, and by whom. */
  discarded: { at: Date; by: string } | null;
  /** Its own link (/plan/{shareToken}), and whether anyone with it may read the plan and suggest edits. */
  shareToken: string;
  isPublic: boolean;
  /** What the plan is about in simple words (#plan-context), or null. */
  context: string | null;
  /** Edit suggestions on this plan, oldest first: from people on the ticket, agents, or guests with its public link. */
  suggestions: PlanSuggestion[];
  /** A change request belongs to a set of designs. Its reply is the first replacement set. */
  designThreads?: Record<string, DesignThread>;
};

export type DesignThread = {
  version: number;
  reply: { version: number; by: string; at: Date } | null;
};

export type PlanSuggestion = {
  id: string; body: string; by: string; from: "person" | "agent" | "guest" | "ziki"; at: Date;
  folded: { at: Date; by: string } | null; design?: DesignFeedback;
  replyTo?: string; thinking?: boolean; reactions?: Record<string, number>;
};

const SUGGESTION_SELECT = {
  zikiReplyToId: true, replyPending: true, reactions: { select: { emoji: true } },
  designRequestVersion: true, designReplyVersion: true,
  arrows: true,
  design: { select: { attachmentId: true, version: { select: { number: true } } } },
  id: true, body: true, guestName: true, createdAt: true, foldedAt: true,
  author: { select: { name: true } },
  agent: { select: { name: true } },
  foldedBy: { select: { name: true } },
  foldedByAgent: { select: { name: true } },
} as const;

type SuggestionRow = PlanRow["suggestions"][number];

function suggestionView(c: SuggestionRow): PlanSuggestion {
  return {
    ...(c.zikiReplyToId ? { replyTo: c.zikiReplyToId } : {}),
    ...(c.replyPending && Date.now() - c.createdAt.getTime() < 120000 ? { thinking: true } : {}),
    ...(c.reactions?.length ? { reactions: c.reactions.reduce<Record<string, number>>((counts, r) => {
      counts[r.emoji] = (counts[r.emoji] ?? 0) + 1;
      return counts;
    }, {}) } : {}),
    ...(c.design ? { design: { attachmentId: c.design.attachmentId, version: c.design.version.number, arrows: designArrows.catch([]).parse(c.arrows) } } : {}),
    id: c.id,
    body: c.body,
    by: c.zikiReplyToId ? "Ziki" : c.agent?.name ?? c.author?.name ?? c.guestName ?? "Guest",
    from: c.zikiReplyToId ? "ziki" : c.agent ? "agent" : c.author ? "person" : "guest",
    at: c.createdAt,
    folded: c.foldedAt ? { at: c.foldedAt, by: c.foldedByAgent?.name ?? c.foldedBy?.name ?? "Someone" } : null,
  };
}

export const PLAN_SUGGESTION_MAX = 4_000;
export const GUEST_NAME_MAX = 60;
/** The plan's context (#plan-context): what it is about in simple words, at the top of its page. */
export const PLAN_CONTEXT_MAX = 255;

/** The plan's own address, from its token. */
export const planSharePath = (token: string) => `/plan/${token}`;

export const attachmentUrl = (id: string) => `/api/attachments/${id}`;

const DESIGN_SELECT = { orderBy: { createdAt: "asc" }, select: { attachment: { select: { id: true, filename: true, contentType: true } } } } as const;

const discussionOrder = [{ createdAt: "asc" as const }, { id: "asc" as const }];
const PLAN_SELECT = {
  bug: { select: { jevResult: true, status: true } },
  id: true, createdAt: true, updatedAt: true, discardedAt: true, shareToken: true, isPublic: true, context: true,
  author: { select: { name: true } },
  discardedBy: { select: { name: true } },
  versions: {
    orderBy: { number: "desc" },
    select: { ...designFields, body: true, createdAt: true, author: { select: { name: true } }, agent: { select: { name: true } }, designs: DESIGN_SELECT },
  },
  suggestions: { orderBy: discussionOrder, select: SUGGESTION_SELECT },
  approvals: { select: { userId: true, guestName: true, version: true, createdAt: true, user: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
} as const;

type DesignRow = { attachment: { id: string; filename: string; contentType: string } };
const designView = (designUrl: (id: string) => string) => ({ attachment: a }: DesignRow): PlanDesign => ({ id: a.id, filename: a.filename, contentType: a.contentType, url: designUrl(a.id) });

type PlanRow = Awaited<ReturnType<typeof findPlans>>[number];
const findPlans = (where: { bugId?: string; discardedAt?: null | { not: null }; shareToken?: string }) =>
  prisma.ticketPlan.findMany({ where, orderBy: { createdAt: "desc" }, select: PLAN_SELECT });

function planView(plan: PlanRow, designUrl: (id: string) => string = attachmentUrl): TicketPlanView | null {
  const versions: PlanVersionView[] = plan.versions.map((v) => ({
    number: v.number,
    body: v.body,
    authorName: v.author.name ?? "Someone",
    agentName: v.agent?.name ?? null,
    createdAt: v.createdAt,
    designs: v.designs.map(designView(designUrl)),
  }));
  const current = versions[0];
  if (!current) return null;
  const designThreads: Record<string, DesignThread> = {};
  const byVersion = new Map(versions.map(v => [v.number, v]));
  for (const note of plan.suggestions) {
    if (!note.designRequestVersion) continue;
    const revised = note.designReplyVersion && byVersion.get(note.designReplyVersion);
    designThreads[note.id] = {
      version: note.designRequestVersion,
      reply: revised ? { version: revised.number, by: revised.agentName ?? revised.authorName, at: revised.createdAt } : null,
    };
  }
  return {
    designThreads,
    id: plan.id,
    designReview: designReviewOf(plan.bug.jevResult, plan.bug.status, plan.versions[0]),
    version: current.number,
    body: current.body,
    authorName: current.authorName,
    agentName: current.agentName,
    updatedAt: current.createdAt,
    designs: current.designs,
    startedBy: plan.author.name ?? "Someone",
    createdAt: plan.createdAt,
    versions,
    approvals: plan.approvals.filter((a) => a.version === current.number).map((a) => ({ userId: a.userId, name: a.user?.name ?? a.guestName ?? "Someone", guest: !a.userId, at: a.createdAt })),
    discarded: plan.discardedAt ? { at: plan.discardedAt, by: plan.discardedBy?.name ?? "Someone" } : null,
    shareToken: plan.shareToken,
    isPublic: plan.isPublic,
    context: plan.context ?? null,
    suggestions: plan.suggestions.map(suggestionView),
  };
}

/** The ticket's plan (a ticket has one at a time), or null when it has none. */
/**
 * #1713: the plan as the agent doing the work reads it with its ticket: the current version's text and context, and
 * who approved that version (empty while nobody has). Approved or not, it is the plan to follow. Null without a plan.
 */
export async function agentPlanBrief(bugId: string, jev: unknown, status: string) {
  const plan = await loadPlan(bugId);
  const designReview = plan?.designReview ?? designReviewOf(jev, status);
  if (!plan) return { plan: null, designReview };
  return { designReview, plan: {
    id: plan.id,
    version: plan.version,
    context: plan.context,
    body: plan.body,
    approved: plan.designReview ? ["approved", "waived"].includes(plan.designReview.step) : plan.approvals.length > 0,
    approvedBy: plan.approvals.map((a) => a.name),
    link: planSharePath(plan.shareToken),
  } };
}

export async function loadPlan(bugId: string): Promise<TicketPlanView | null> {
  const [plan] = await findPlans({ bugId, discardedAt: null });
  return plan ? planView(plan) : null;
}

/** The ticket's discarded plans, newest first, for its Activity. */
export async function loadDiscardedPlans(bugId: string): Promise<TicketPlanView[]> {
  return (await findPlans({ bugId, discardedAt: { not: null } })).map((plan) => planView(plan)).filter((plan): plan is TicketPlanView => plan !== null);
}

export class PlanError extends Error {}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Plan edits and review decisions take the same row lock before reading the current version. */
async function lockPlanTicket(tx: Tx, bugId: string) {
  const [ticket] = await tx.$queryRaw<{ status: string; design: boolean }[]>`
    SELECT "status"::text AS status, ("jevResult"->>'category' = 'design_change') IS TRUE AS design
    FROM "Bug" WHERE "id" = ${bugId} AND "isDeleted" = false FOR NO KEY UPDATE`;
  if (!ticket) throw new PlanError("Ticket not found.");
  if (!ticket.design) return false;
  if (ticket.status !== "feedback" && await tx.ticketPlanVersion.findFirst({
    where: { plan: { bugId, discardedAt: null }, designApprovedAt: { not: null } }, select: { id: true },
  })) throw new PlanError("This design was approved. Keep its plan as the record of that decision.");
  return ticket.status === "feedback";
}

/**
 * Add a version to a plan: its text, by a person (or an agent for its owner). It keeps the designs of the version
 * before, less `removeDesignIds`, and adds the images among `files`, sent in the same call. Answers its number.
 */
async function addVersion(tx: Tx, input: { planId: string; bugId: string; body: string; authorId: string; agentId?: string | null; files?: readonly CallFile[]; replaceDesigns?: boolean; removeDesignIds?: string[] }): Promise<number> {
  const held = await lockPlanTicket(tx, input.bugId);
  const active = await tx.ticketPlan.findFirst({ where: { id: input.planId, bugId: input.bugId, discardedAt: null }, select: { id: true } });
  if (!active) throw new PlanError("This plan has changed. Refresh the ticket.");
  const previous = await tx.ticketPlanVersion.findFirst({ where: { planId: input.planId }, orderBy: { number: "desc" }, select: { ...designFields, designs: { orderBy: { createdAt: "asc" }, select: { attachmentId: true } } } });
  const files = input.files ?? [];
  if (files.length) {
    const { organisationId } = await tx.bug.findUniqueOrThrow({ where: { id: input.bugId }, select: { organisationId: true } });
    await storeCallFiles(tx, files, { uploaderId: input.authorId, organisationId, bugId: input.bugId });
  }
  // Images are the designs; any other file only goes on the ticket.
  const added = files.filter((file) => file.kind === "image").map((file) => file.id);
  const removed = new Set(input.removeDesignIds ?? []);
  if ((held || input.replaceDesigns) && added.length !== files.length) {
    throw new PlanError("Send the designs as images.");
  }
  if (input.replaceDesigns && !added.length) throw new PlanError("Send the replacement designs with the plan.");
  const replacing = (held || input.replaceDesigns) && added.length > 0;
  if (held && input.agentId && (files.length || previous?.designChanges || !previous?.designs.length) && !added.length) {
    throw new PlanError("Attach a screenshot of the proposed design.");
  }
  if (replacing) {
    const prior = previous?.designChanges ? previous.designs.map(d => d.attachmentId) : [];
    const images = await tx.attachment.findMany({ where: { id: { in: [...added, ...prior] } }, select: { id: true, data: true } });
    const hashes = new Map(images.map(image => [image.id, createHash("sha256").update(image.data).digest("hex")]));
    const options = new Set(added.map(id => hashes.get(id)));
    if (options.size !== added.length) throw new PlanError("Use different screenshots for each option.");
    if (prior.length && prior.length === added.length && prior.every(id => options.has(hashes.get(id)))) {
      throw new PlanError("Include a revised design before resubmitting.");
    }
  }
  const designs = replacing ? added
    : [...new Set([...(previous?.designs ?? []).map((d) => d.attachmentId).filter((id) => !removed.has(id)), ...added])];
  const answered = replacing && designs.length > 0;
  if (held) {
    await tx.issueReview.deleteMany({ where: { bugId: input.bugId } });
  }
  const number = (previous?.number ?? 0) + 1;
  await tx.ticketPlanVersion.create({
    data: {
      planId: input.planId,
      number,
      body: input.body.trim().slice(0, PLAN_MAX),
      authorId: input.authorId,
      agentId: input.agentId ?? null,
      designChanges: held && !answered ? previous?.designChanges : null,
      resubmitted: held && Boolean(previous?.resubmitted || (previous?.designChanges && answered)),
      designs: designs.length ? { createMany: { data: designs.map((attachmentId, i) => ({ attachmentId, createdAt: new Date(Date.now() + i) })) } } : undefined,
    },
  });
  // A text edit can carry the request forward. Only replacement options answer it.
  if (answered && previous?.designChanges) {
    await tx.ticketPlanSuggestion.updateMany({
      where: { planId: input.planId, designRequestVersion: { not: null }, designReplyVersion: null },
      data: { designReplyVersion: number },
    });
  }
  await tx.ticketPlan.update({ where: { id: input.planId }, data: { updatedAt: new Date() } });
  return number;
}

/**
 * A plan from the chat or an agent: the ticket's plan when it has none, otherwise the next version of its plan. With
 * the images among `files` as designs. Answers whether it started the plan, and the version.
 */
export async function proposePlan(input: { bugId: string; body: string; authorId: string; agentId?: string | null; files?: readonly CallFile[]; replaceDesigns?: boolean; context?: string | null }): Promise<{ started: boolean; version: number }> {
  const context = input.context?.trim().replace(/\s+/g, " ").slice(0, PLAN_CONTEXT_MAX) || null;
  return prisma.$transaction(async (tx) => {
    await lockPlanTicket(tx, input.bugId);
    const existing = await tx.ticketPlan.findFirst({ where: { bugId: input.bugId, discardedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true } });
    const planId = existing?.id ?? (await tx.ticketPlan.create({ data: { bugId: input.bugId, authorId: input.authorId, context }, select: { id: true } })).id;
    // #plan-context: a new version with a context replaces it; without one the last stays.
    if (existing && context) await tx.ticketPlan.update({ where: { id: planId }, data: { context } });
    const version = await addVersion(tx, { ...input, planId });
    return { started: !existing, version };
  }, input.files?.length ? FILE_TRANSACTION : undefined);
}

async function planOn(bugId: string, planId?: string | null, discarded = false) {
  const where = { bugId, discardedAt: discarded ? { not: null } : null };
  const plan = await prisma.ticketPlan.findFirst({
    where: planId ? { ...where, id: planId } : where,
    orderBy: { createdAt: "desc" },
    select: { id: true, versions: { orderBy: { number: "desc" }, take: 1, select: { number: true, body: true } } },
  });
  if (!plan) throw new PlanError(planId ? "Plan not found." : "This ticket has no plan yet.");
  return { id: plan.id, version: plan.versions[0]?.number ?? 0, body: plan.versions[0]?.body ?? "" };
}

/** Edit the plan: a new version (the earlier ones stay as they were), so people approve it again. */
export async function editPlan(bugId: string, input: { body: string; authorId: string; agentId?: string | null; planId?: string | null; removeDesignIds?: string[] }): Promise<number> {
  const plan = await planOn(bugId, input.planId);
  const body = input.body.trim();
  if (!body) throw new PlanError("The plan can't be empty.");
  if (body === plan.body.trim() && !input.removeDesignIds?.length) throw new PlanError("Nothing changed.");
  return prisma.$transaction((tx) => addVersion(tx, { planId: plan.id, bugId, body, authorId: input.authorId, agentId: input.agentId, removeDesignIds: input.removeDesignIds }));
}

/** Discard the plan, every version with it: it leaves the Plan tab and stays in Activity, where it can be restored. */
export async function discardPlan(bugId: string, planId: string, userId: string): Promise<void> {
  const plan = await planOn(bugId, planId);
  await prisma.$transaction(async tx => {
    if (await lockPlanTicket(tx, bugId)) throw new PlanError("A design review needs a plan. Edit it to propose another version.");
    await tx.ticketPlan.update({ where: { id: plan.id }, data: { discardedAt: new Date(), discardedById: userId } });
  });
}

/** Bring a discarded plan back, as it was. A ticket has one plan at a time, so only while it has none. */
export async function restorePlan(bugId: string, planId: string): Promise<void> {
  const plan = await planOn(bugId, planId, true);
  await prisma.$transaction(async tx => {
    await lockPlanTicket(tx, bugId);
    if (await tx.ticketPlan.findFirst({ where: { bugId, discardedAt: null }, select: { id: true } })) throw new PlanError("This ticket already has a plan.");
    await tx.ticketPlan.update({ where: { id: plan.id }, data: { discardedAt: null, discardedById: null } });
  });
}

/** A person approves the plan's current version (its author too). */
export async function approvePlan(bugId: string, planId: string, userId: string): Promise<void> {
  const plan = await planOn(bugId, planId);
  await approveSharedPlan(planId, plan.version, { userId });
}

async function ordinaryPlan(planId: string) {
  const plan = await prisma.ticketPlan.findUnique({ where: { id: planId }, select: {
    bug: { select: { status: true, jevResult: true } },
    versions: { orderBy: { number: "desc" }, take: 1, select: { ...designFields, designs: { orderBy: { createdAt: "asc" }, select: { attachmentId: true } } } },
  } });
  if (!plan || designReviewOf(plan.bug.jevResult, plan.bug.status, plan.versions[0])) {
    throw new PlanError("A design decision must be made on the ticket by a reviewer.");
  }
}

/**
 * "I approve this plan, go ahead", from the plan's own page: a signed-in person approves as themself; a guest on a
 * public plan gives their name. It counts for the current version, as a thumbs up on the ticket does.
 */
export async function approveSharedPlan(planId: string, version: number, by: { userId: string } | { guestName: string }): Promise<void> {
  await ordinaryPlan(planId);
  if ("userId" in by) {
    await prisma.ticketPlanApproval.upsert({
      where: { planId_userId: { planId, userId: by.userId } },
      create: { planId, userId: by.userId, version },
      update: { version, createdAt: new Date() },
    });
    return;
  }
  const guestName = by.guestName.trim().slice(0, GUEST_NAME_MAX);
  if (!guestName) throw new PlanError("Say who you are first.");
  // One approval per name and version: approving again with the same name changes nothing.
  const existing = await prisma.ticketPlanApproval.findFirst({ where: { planId, userId: null, guestName, version }, select: { id: true } });
  if (!existing) await prisma.ticketPlanApproval.create({ data: { planId, guestName, version } });
}

export async function withdrawPlanApproval(bugId: string, planId: string, userId: string): Promise<void> {
  const plan = await planOn(bugId, planId);
  await ordinaryPlan(planId);
  await prisma.ticketPlanApproval.deleteMany({ where: { planId: plan.id, userId } });
}

const DecisionSchema = z.object({
  kind: z.enum(["comment", "plan", "edit"]).describe("comment: context, a question, a report, a reply. plan: how the work should be done, or a change to the current plan. edit: only a change to the ticket's title or description, with nothing else to keep."),
  reply: z.string().describe("One short sentence to the person: what you did with their message."),
  title: z.string().nullable().describe("A new title for the ticket when the person asks to rename it or what they said makes the title wrong; otherwise null."),
  description: z.string().nullable().describe("The ticket's whole revised description when what they said changes what the ticket asks for; otherwise null."),
  plan: z.string().nullable().describe("When kind is plan: the whole plan in Markdown. Null for a comment."),
  context: z.string().nullable().describe("When kind is plan: what the plan is about, in simple words for someone who has never seen the ticket, at most 255 characters. Null for a comment."),
});
export type ChatDecision = z.infer<typeof DecisionSchema>;

function decisionPrompt(ticket: { number: number; title: string; description: string }, current: string | null): string {
  return [
    "You sort what people and AI agents type in a software ticket's chat. Each message is either:",
    "- a comment: context, a report, a question, an answer, a reply to someone. It is posted to the ticket's comments as typed.",
    "- a plan: how the work should be done (an approach, steps, a design), or a change to the current plan. It becomes the",
    "  ticket's plan, or the next version of it when it has one. Write the whole plan in concise Markdown. Start with a",
    "  short Summary: two or three short sentences in plain language on what changes for people and why. Then",
    "  Approach, Steps, Out of scope, and Open questions while any remain. Keep what the person decided; don't invent",
    "  decisions nobody made. List them as open questions. For UI work without designs, ask the working agent to build a",
    "  local HTML and CSS mockup and attach browser screenshots under Proposed design before implementation.",
    "  For a design hold, keep it brief. Recommend one design, keep alternatives out of the plan and wait for a human to approve.",
    "  With a current plan, start from it and change only what they said. Images sent with a",
    "  plan are its designs: refer to them as the attached designs. With a plan, also give its context: what it is about",
    "  overall, in simple words someone who has never seen the ticket understands, at most 255 characters.",
    "When unsure, it is a comment. A request like \"draft a plan for this\" is a plan: draft it from the ticket.",
    "",
    "Whatever the kind, also decide whether the ticket itself should change:",
    "- title: when the person asks to rename the ticket, or what they said makes its title wrong, give the new title",
    "  (3 to 200 characters). Otherwise null.",
    "- description: when what they said changes what the ticket asks for (a requirement, a size, a behaviour, the scope),",
    "  give the whole revised description: the same structure, headings and wording, with only what they changed updated,",
    "  10 to 5,000 characters. Otherwise null. A question, a report of what they saw, or a how-to-do-it detail that only",
    "  belongs in the plan doesn't change the description.",
    "A message that only renames the ticket or changes its description, and has nothing else to keep, is kind edit.",
    "",
    `Ticket #${ticket.number}, its title: ${ticket.title}`,
    "",
    "Its description:",
    "",
    ticket.description.slice(0, 8000),
    "",
    current ? `The current plan:\n\n${current.slice(0, 12000)}` : "The ticket has no plan yet.",
  ].join("\n");
}

export type DecideOutcome = { ok: true; decision: ChatDecision } | { ok: false; error: string };

/** Ask Ziki's LLM whether a chat message is a comment or a plan; the turns before it give it context. */
export async function decideChatMessage(input: {
  bugId: string;
  organisationId: string;
  userId: string;
  agentId?: string | null;
  text: string;
  images: number;
  history?: ClaudeMessage[];
  /** When the person sent it. */
  requestedAt: Date;
}): Promise<DecideOutcome> {
  const ticket = await prisma.bug.findUnique({ where: { id: input.bugId }, select: { number: true, title: true, description: true } });
  if (!ticket) return { ok: false, error: "Ticket not found." };
  const current = await prisma.ticketPlanVersion.findFirst({ where: { plan: { bugId: input.bugId, discardedAt: null } }, orderBy: [{ plan: { createdAt: "desc" } }, { number: "desc" }], select: { body: true } });
  const said = input.images ? `${input.text}\n\n(${input.images} image${input.images === 1 ? "" : "s"} attached)` : input.text;
  const messages: ClaudeMessage[] = [...(input.history ?? []).slice(-10), { role: "user", content: said }];
  while (messages.length && messages[0].role !== "user") messages.shift();
  const outcome = await askClaude({
    actor: { organisationId: input.organisationId, userId: input.userId, agentId: input.agentId ?? null },
    purpose: "ticket_chat",
    where: "ticket-chat",
    requestedAt: input.requestedAt,
  }, {
    system: decisionPrompt({ ...ticket, description: ticket.description ?? "" }, current?.body ?? null),
    messages,
    schema: DecisionSchema,
    maxTokens: 4000,
    effort: "low",
  });
  if (outcome.status === "ok") {
    const decision = outcome.value;
    if (decision.kind === "plan" && !decision.plan?.trim()) return { ok: true, decision: { ...decision, kind: "comment" } };
    return { ok: true, decision };
  }
  logger.warn("[ticket-chat] Ziki didn't decide", { status: outcome.status });
  return {
    ok: false,
    error: outcome.status === "not_configured" ? "Ziki's assistant isn't set up on this server (ZIKI_CLAUDE_API_KEY)."
      : outcome.status === "budget_exhausted" ? "Today's AI allowance is used up."
      : "Ziki couldn't read it right now.",
  };
}

/** Make a plan's link public (anyone with it reads and suggests edits) or private again (the ticket's people only). */
export async function setPlanPublic(bugId: string, planId: string, isPublic: boolean): Promise<void> {
  const plan = await planOn(bugId, planId);
  await prisma.ticketPlan.update({ where: { id: plan.id }, data: { isPublic } });
}

/**
 * Only human design feedback gets a clarification. Someone on the ticket, an agent (for its owner
 * `authorId`), or a named guest with the plan's public link. Answers its id.
 */
export async function addPlanSuggestion(input: { planId: string; body: string; authorId?: string | null; agentId?: string | null; guestName?: string | null; design?: DesignFeedback }): Promise<string> {
  const body = input.body.trim().slice(0, PLAN_SUGGESTION_MAX);
  if (!body) throw new PlanError("Write your suggestion first.");
  const guestName = input.authorId ? null : (input.guestName ?? "").trim().slice(0, GUEST_NAME_MAX);
  if (!input.authorId && !guestName) throw new PlanError("Say who you are first.");
  let target: { designId?: string; arrows?: DesignFeedback["arrows"] } = {};
  if (input.design !== undefined) {
    const parsed = designFeedback.safeParse(input.design);
    if (!parsed.success) throw new PlanError("Check the highlighted area and try again.");
    const { attachmentId, version, arrows } = parsed.data;
    const current = await prisma.ticketPlanVersion.findFirst({
      where: { planId: input.planId, plan: { discardedAt: null, bug: { isDeleted: false } } },
      orderBy: { number: "desc" },
      select: { number: true, designs: { where: { attachmentId }, select: { id: true } } },
    });
    if (!current || current.number !== version || !current.designs[0]) {
      throw new PlanError("This design has changed. Refresh the plan to review the latest version.");
    }
    target = { designId: current.designs[0].id, arrows };
  }
  const made = await prisma.ticketPlanSuggestion.create({
    data: { planId: input.planId, body, authorId: input.authorId ?? null, agentId: input.agentId ?? null, guestName,
      replyPending: Boolean(target.designId && !input.agentId && input.authorId), ...target },
    select: { id: true },
  });
  return made.id;
}

/**
 * Fold an edit suggestion into its plan: a new version adds it, as said and by whom, under "From edit suggestions", and
 * it is marked folded. People approve the new version; edit the plan to work it in further. `by` is the person, or an
 * agent and its owner.
 */
export async function foldPlanSuggestion(bugId: string, planId: string, suggestionId: string, by: { userId: string; agentId?: string | null }): Promise<void> {
  const plan = await planOn(bugId, planId);
  const comment = await prisma.ticketPlanSuggestion.findFirst({ where: { id: suggestionId, planId: plan.id }, select: { ...SUGGESTION_SELECT } });
  if (!comment) throw new PlanError("Suggestion not found.");
  if (comment.zikiReplyToId || (comment.design && comment.design.version.number !== plan.version))
    throw new PlanError("Only feedback on the current design can be folded into the plan.");
  if (comment.foldedAt) return;
  const view = suggestionView(comment);
  const current = plan;
  const quoted = view.body.split("\n").map((line) => `> ${line}`).join("\n");
  const entry = `${quoted}\n>\n> — ${view.by}${view.from === "person" ? "" : ` (${view.from})`}`;
  const heading = "## From edit suggestions";
  const body = current.body.includes(heading) ? `${current.body.trimEnd()}\n\n${entry}` : `${current.body.trimEnd()}\n\n${heading}\n\n${entry}`;
  await prisma.$transaction(async (tx) => {
    await addVersion(tx, { planId: plan.id, bugId, body, authorId: by.userId, agentId: by.agentId });
    await tx.ticketPlanSuggestion.update({ where: { id: comment.id }, data: { foldedAt: new Date(), foldedById: by.userId, foldedByAgentId: by.agentId ?? null } });
  });
}

export type SharedPlan = TicketPlanView & {
  ticket: { id: string; number: number; title: string; projectId: string; organisationId: string; organisationName: string; path: string | null; repoUrl: string | null };
};

/** A plan by its link (#1713): not a discarded one, nor on a deleted ticket. Designs are served through the link. */
export async function loadSharedPlan(token: string): Promise<SharedPlan | null> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const [row] = await findPlans({ shareToken: token, discardedAt: null });
  if (!row) return null;
  const bug = await prisma.ticketPlan.findUniqueOrThrow({
    where: { id: row.id },
    select: { bug: { select: { id: true, number: true, title: true, isDeleted: true, projectId: true, organisationId: true, organisation: { select: { name: true, slug: true } }, project: { select: { slug: true, repoUrl: true } } } } },
  }).then((p) => p.bug);
  if (bug.isDeleted || !bug.projectId) return null;
  const view = planView(row, (id) => `/api/public/plans/${token}/designs/${id}`);
  if (!view) return null;
  return {
    ...view,
    ticket: {
      id: bug.id, number: bug.number, title: bug.title, projectId: bug.projectId, organisationId: bug.organisationId, organisationName: bug.organisation.name,
      // #plan-context: the ticket's own page (for people in the project) and the project's repository.
      path: bug.project ? `/${bug.organisation.slug}/${bug.project.slug}/${bug.number}` : null,
      repoUrl: bug.project?.repoUrl ?? null,
    },
  };
}
