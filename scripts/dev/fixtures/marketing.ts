/**
 * Marketing for a fixture organisation (#marketing-assets): the default marketing task types, a few assets in each
 * (with scores where it has been rated), marketing tickets on those assets in every marketing state, and a few
 * still in Feedback, waiting for review. The Demo organisation has its own, richer set (generate.ts); the other
 * fixture organisations call this so their Marketing pages have something to show. Ids start with the caller's
 * prefix, so a rerun of the organisation replaces only its own rows.
 */
import type { PrismaClient, Status, Substatus } from "@prisma/client";
import { DEFAULT_MARKETING_TASK_TYPES } from "../../../lib/marketing/default-task-types";
import { assetSlugBase } from "../../../lib/marketing/asset-slug";

const MINUTE = 60_000;

type TypeKey = "page" | "blog" | "social" | "outreach" | "seo" | "video";
/** The default types in their tab order, each with a short key. */
const TYPE_KEYS: TypeKey[] = ["page", "blog", "social", "outreach", "seo", "video"];

type AssetSpec = { key: string; type: TypeKey; name: string; url?: (site: string) => string; score?: [number, string] };
const ASSETS: AssetSpec[] = [
  { key: "home", type: "page", name: "Home page", url: (site) => site, score: [64, "A clear headline, but no proof from customers yet."] },
  { key: "pricing", type: "page", name: "Pricing", url: (site) => `${site}/pricing`, score: [72, "Plans are clear; the yearly discount is hard to find."] },
  { key: "signup", type: "page", name: "Sign-up page", url: (site) => `${site}/signup` },
  { key: "guide", type: "blog", name: "Getting started guide", score: [58, "Covers setup, stops before the first real task."] },
  { key: "story", type: "blog", name: "Customer story", score: [81, "Real numbers and a named customer."] },
  { key: "launch", type: "social", name: "Launch thread" },
  { key: "tips", type: "social", name: "Weekly tips", score: [46, "Posted twice, then stopped."] },
  { key: "newsletters", type: "outreach", name: "Partner newsletters" },
  { key: "forums", type: "outreach", name: "Community forums" },
  { key: "keywords", type: "seo", name: "Search keywords", score: [35, "Ranks for the brand name only."] },
  { key: "tour", type: "video", name: "Product tour" },
  { key: "clips", type: "video", name: "Feature clips" },
];

type MarketingSubstatus = "open" | "in_progress" | "requires_review" | "accepted" | "published" | "closed";
const STATUS_OF: Record<MarketingSubstatus, Status> = { open: "open", in_progress: "in_progress", requires_review: "done", accepted: "done", published: "resolved", closed: "closed" };

type TicketSpec = { asset: string; substatus: MarketingSubstatus; title: string; summary: string };
const TICKETS: TicketSpec[] = [
  { asset: "home", substatus: "open", title: "Rewrite the home page headline around the main benefit", summary: "The headline says what the product is, not what it does for people." },
  { asset: "pricing", substatus: "in_progress", title: "Add a comparison table to the pricing page", summary: "People can't see at a glance what each plan adds." },
  { asset: "signup", substatus: "requires_review", title: "Cut the sign-up form to three fields", summary: "Every extra field loses people before they start." },
  { asset: "guide", substatus: "accepted", title: "Extend the getting started guide to the first real task", summary: "The guide ends at setup; new teams stall right after." },
  { asset: "story", substatus: "published", title: "Publish a customer story with real numbers", summary: "One named customer, the problem, and what changed." },
  { asset: "launch", substatus: "open", title: "Draft a launch thread for the next release", summary: "Five posts: the problem, the change, a clip, a quote, the link." },
  { asset: "tips", substatus: "in_progress", title: "Post one tip a week for a month", summary: "Short, useful tips keep the account active between releases." },
  { asset: "newsletters", substatus: "requires_review", title: "Pitch three newsletters our users read", summary: "A short pitch each, with one useful angle for their readers." },
  { asset: "forums", substatus: "open", title: "Answer five questions in community forums", summary: "Helpful answers where people already ask about this problem." },
  { asset: "keywords", substatus: "in_progress", title: "Find ten keywords we could rank for", summary: "Search terms with real volume that we can answer well." },
  { asset: "tour", substatus: "open", title: "Record a two-minute product tour", summary: "One task, start to finish, with no cuts." },
  { asset: "clips", substatus: "closed", title: "Cut a clip for every button in the app", summary: "Closed: too many clips for too little reach." },
];

type IdeaSpec = { asset: string; title: string; summary: string; rationale: string };
const IDEAS: IdeaSpec[] = [
  { asset: "pricing", title: "Show the yearly discount on the pricing page", summary: "Put the saving next to each plan's price.", rationale: "People who would pay yearly don't see that it is cheaper." },
  { asset: "guide", title: "A post comparing us with spreadsheets", summary: "What teams gain when they move off a spreadsheet.", rationale: "Most new teams come from a spreadsheet." },
  { asset: "clips", title: "Share a short clip of each new feature", summary: "Ten seconds, no voice, posted the day it ships.", rationale: "Clips get more reach than screenshots." },
  { asset: "keywords", title: "Add answers to common questions on the main pages", summary: "A short questions section on the home and pricing pages.", rationale: "Search shows question answers prominently." },
];

export type MarketingFixture = {
  /** Every id starts with it, e.g. "fx-ws-work". */
  prefix: string;
  organisationId: string;
  /** The project the marketing work is filed in. */
  projectId: string;
  ownerId: string;
  /** The site the assets live on, e.g. "https://demo-work.example". */
  site: string;
  now: number;
};

export async function loadMarketing(db: PrismaClient, fx: MarketingFixture): Promise<void> {
  const typeId = (key: TypeKey) => `${fx.prefix}-issuetype-${key}`;
  const assetId = (key: string) => `${fx.prefix}-asset-${key}`;
  const typeOfAsset = new Map(ASSETS.map((asset) => [asset.key, asset.type]));

  // The Marketing tabs list types oldest first: a second apart keeps them in order.
  for (const [index, key] of TYPE_KEYS.entries()) {
    const t = DEFAULT_MARKETING_TASK_TYPES[index];
    await db.issueType.create({
      data: { id: typeId(key), organisationId: fx.organisationId, name: t.name, description: t.description, goal: t.goal, track: "marketing", createdAt: new Date(fx.now - 60 * 24 * 60 * MINUTE + index * 1000) },
    });
  }
  for (const [index, asset] of ASSETS.entries()) {
    await db.marketingAsset.create({
      data: {
        id: assetId(asset.key),
        organisationId: fx.organisationId,
        typeId: typeId(asset.type),
        name: asset.name,
        slug: assetSlugBase(asset.name),
        url: asset.url ? asset.url(fx.site) : null,
        ...(asset.score ? { score: asset.score[0], scoreNote: asset.score[1], scoredAt: new Date(fx.now - 3 * 24 * 60 * MINUTE) } : {}),
        createdAt: new Date(fx.now - 50 * 24 * 60 * MINUTE + index * 1000),
      },
    });
  }

  // In number order: a trigger numbers tickets from the organisation's counter.
  for (const [index, ticket] of TICKETS.entries()) {
    const held = ticket.substatus !== "open" && ticket.substatus !== "closed";
    await db.bug.create({
      data: {
        id: `${fx.prefix}-mbug-${index + 1}`,
        organisationId: fx.organisationId,
        projectId: fx.projectId,
        track: "marketing",
        typeId: typeId(typeOfAsset.get(ticket.asset)!),
        assetId: assetId(ticket.asset),
        title: ticket.title,
        summary: ticket.summary,
        description: `## Summary\n\n${ticket.summary}\n`,
        status: STATUS_OF[ticket.substatus],
        substatus: ticket.substatus as Substatus,
        reporterId: fx.ownerId,
        beneficiaryUserId: fx.ownerId,
        assigneeId: held ? fx.ownerId : null,
        ...(ticket.substatus === "closed" ? { closeReason: "not_planned", closeEvidence: "Too many clips for too little reach.", closedAt: new Date(fx.now - 2 * 24 * 60 * MINUTE) } : {}),
        createdAt: new Date(fx.now - (TICKETS.length - index) * 5 * 60 * MINUTE),
      },
    });
  }
  for (const [index, idea] of IDEAS.entries()) {
    await db.bug.create({
      data: {
        id: `${fx.prefix}-midea-${index + 1}`,
        organisationId: fx.organisationId,
        projectId: fx.projectId,
        track: "marketing",
        typeId: typeId(typeOfAsset.get(idea.asset)!),
        assetId: assetId(idea.asset),
        title: idea.title,
        summary: idea.summary,
        description: `## Summary\n\n${idea.summary}\n`,
        rationale: idea.rationale,
        status: "feedback",
        substatus: "needs_review",
        reporterId: fx.ownerId,
        beneficiaryUserId: fx.ownerId,
        createdAt: new Date(fx.now - (IDEAS.length - index) * 3 * 60 * MINUTE),
      },
    });
  }
}
