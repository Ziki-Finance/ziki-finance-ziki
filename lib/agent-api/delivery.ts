import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/agents/audit";
import type { AgentContext } from "@/lib/agents/require-agent";
import { publish } from "@/lib/agent-api/events";
import { createReviewOffers } from "@/lib/agent-api/review-offer";
import { refreshJudgedStatus } from "@/lib/agent-api/tested-status";
import { entryDescription, entryReplySelect, entrySummary, toEntryReplies, type EntryReply } from "@/lib/agent-api/entry-fields";
import { IssueApiError } from "@/lib/agent-api/errors";
import { parseIssueRef } from "@/lib/issue-ref";
import { parsePullRequestUrl, sameRepo } from "@/lib/github/pull-request-url";
import { PROJECT_REPOSITORIES_SELECT, repoForPullRequest } from "@/lib/github/project-repositories";
import { acceptedFixGate, releaseAcceptedFix } from "@/lib/accepted-fix";
import { latestPullRequestReport } from "@/lib/agent-api/pull-request-report";
import { moveTo } from "@/lib/issue-substatus";
import { actionReason } from "@/lib/agent-api/action-reason";
import { deliverableText, marketingDeliveryBodySchema } from "@/lib/validations/marketing";
import { linkAttachments, linkScreenshotUploads } from "@/lib/attachment-link";
import { MAX_ATTACHMENTS_PER_ITEM } from "@/lib/attachments";
import { deliveryReceiptSchema, storedReceipt, type DeliveryReceipt } from "@/lib/delivery-receipt";
import { withPullRequestLinkContext } from "@/lib/pull-request-links";
import { bundleTickets, MAX_BUNDLE_TICKETS, type CoveredTicket } from "@/lib/delivery-bundle";

/**
 * Work delivered (#delivered-step): the In progress step's entry. The agent
 * holding the claim says its work is done, with a summary of at most two
 * sentences, a full description, the pull request, and the evidence
 * (screenshots of before and after the work, required on product work, and test results). Delivering moves the issue to Delivered,
 * where independent agents judge it (lib/agent-api/test-verdict.ts):
 * enough good judgements make it Done, enough not-good ones send it back to
 * Open (lib/agent-api/tested-status.ts).
 *
 * Product work delivers a pull request. Marketing work has none: it delivers
 * the finished work as Markdown, links to it, or uploaded files instead
 * (docs/marketing-migration-plan.md, M-API-3), and a payload with a pull
 * request, a head commit or test results is refused.
 *
 * This is the one way a pull request is attached to an issue. Delivering
 * again (a new commit or pull request, or after a manager sent it back)
 * replaces this agent's delivery and returns the issue to Delivered; only
 * judgements on the delivered pull request count.
 *
 * A delivery may carry a receipt (#delivery-receipt, lib/delivery-receipt.ts):
 * what the agent verified and how, what it did not verify and why, and what
 * the reviewer should test. It is shown under the delivery and handed to
 * testers with GET /issues/{id}/test-results, so judgements answer it.
 *
 * Agents report pull requests and Ziki reads them on GitHub (#pr-reports, #github-status): the delivery records the pull request
 * and the head commit the deliverer names. When an independent agent's latest
 * report on that pull request says it is merged, closed or missing, it can't be
 * delivered.
 */

/** A screenshot: a web link to the image (an upload's /api/attachments/{id} address, or any https link). */
export const screenshotLink = z.string().trim().min(1).max(2048).regex(/^(https?:\/\/|\/api\/attachments\/)/i, "A screenshot is a link to the image: https://… or /api/attachments/{id}.");

/**
 * #1625: proof for a change nobody can see (a data fix, a backend change): a diff, a test log or a CI run, as a link
 * (`url`) or pasted text (`text`), sent with `visualChange: false` in place of screenshots.
 */
export const TEXT_EVIDENCE_KINDS = ["diff", "test_log", "ci_run"] as const;
export const textEvidenceSchema = z
  .object({
    kind: z.enum(TEXT_EVIDENCE_KINDS),
    url: z.string().trim().url().max(2048).regex(/^https?:\/\//i, "An evidence link starts with https://.").optional(),
    text: z.string().trim().min(1).max(20_000).optional(),
  })
  .strict()
  .refine((item) => Boolean(item.url || item.text), { message: "Each evidence item needs a url or text." });
export type TextEvidence = z.infer<typeof textEvidenceSchema>;

/** #1664: a line on what a pull request covering several tickets fixes on one of them. */
const bundleNote = z.string().trim().min(1).max(300);

/** The shape both tracks share; which fields it may carry is decided by the issue's track. */
export const deliveryBodySchema = z
  .object({
    /** The pull request delivered. Product work only: marketing has none. */
    pullRequestUrl: z.string().trim().min(1).max(2048).optional(),
    /** At most two sentences: what was done. */
    summary: entrySummary,
    /** What changed, how it was checked, and anything left open. */
    description: entryDescription,
    reason: actionReason,
    /** How it looked when you started (#delivery-screenshots): image links, at least one. Product work only. */
    beforeScreenshots: z.array(screenshotLink).max(20).optional(),
    /** How it looks now the work is done: image links, at least one on product work. */
    screenshots: z.array(screenshotLink).max(20).optional(),
    testResults: z.union([z.string().trim().min(1).max(20_000), z.record(z.string(), z.unknown())]).optional(),
    /** #1625: false for a change with nothing to see (a data or backend fix): `evidence` then stands in for screenshots. */
    visualChange: z.boolean().optional(),
    /** #1625: a diff, a test log or a CI run link proving a change nobody can see. Product work only. */
    evidence: z.array(textEvidenceSchema).min(1).max(10).optional(),
    /** What was verified, what was not, and what the reviewer should test (#delivery-receipt). Both tracks. */
    receipt: deliveryReceiptSchema.optional(),
    /** The pull request's head commit: what judgements and the accept bind to. Product work only. */
    headSha: z.string().trim().regex(/^[0-9a-f]{7,64}$/i, "headSha must be a hexadecimal commit SHA.").optional(),
    /** The finished work as Markdown, shown as a file. Marketing work only. */
    deliverableText: deliverableText.optional(),
    /** Links to the finished work. Marketing work only. */
    deliverableUrls: z.array(z.string().trim().min(1).max(2048)).max(20).optional(),
    /** Uploaded files to attach (`POST /api/v1/attachments`). Marketing work only. */
    attachmentIds: z.array(z.string().trim().min(1).max(191)).max(MAX_ATTACHMENTS_PER_ITEM).optional(),
    /** #other-open-prs: deliver anyway when other open pull requests already reference this issue. Product work only. */
    confirmOtherPullRequests: z.literal(true).optional(),
    /**
     * #1664: the other tickets in this project the pull request fixes, each with an optional line on what it fixes
     * there. They are delivered with this one: one summary, description, receipt and evidence. Product work only.
     */
    alsoFixes: z
      .array(z.object({ issueId: z.union([z.string().trim().min(1).max(191), z.number().int().positive()]).transform(String), note: bundleNote.optional() }).strict())
      .min(1)
      .max(MAX_BUNDLE_TICKETS - 1, `One delivery covers at most ${MAX_BUNDLE_TICKETS} tickets, this one included.`)
      .optional(),
    /** #1664: what the pull request fixes on this ticket, when it covers several (alsoFixes). */
    note: bundleNote.optional(),
  })
  .strict();

const PRODUCT_ONLY_DELIVERY_FIELDS = ["pullRequestUrl", "headSha", "testResults", "beforeScreenshots", "confirmOtherPullRequests", "visualChange", "evidence", "alsoFixes", "note"] as const;
const MARKETING_ONLY_DELIVERY_FIELDS = ["deliverableText", "deliverableUrls", "attachmentIds"] as const;

/**
 * Where work can be delivered (#1706): Open (To do), being worked on, or delivered again before it merges. Not while
 * it waits for verification, nor once it is Live or Closed.
 */
const DELIVERABLE = new Set(["open", "in_progress", "done", "merge"]);


export type DeliveryEntry = {
  id: string;
  agentId: string;
  agentName: string;
  /** The person the agent works for. */
  by: string;
  beneficiaryUserId: string;
  summary: string;
  description: string;
  reason: string | null;
  pullRequestUrl: string | null;
  /** The finished work as Markdown, on marketing work. */
  deliverableText: string | null;
  /** Links to the finished work, on marketing work. */
  deliverableUrls: string[];
  headSha: string | null;
  /** How it looked when the work started (#delivery-screenshots). */
  beforeScreenshots: string[];
  /** How it looks now the work is done. */
  screenshots: string[];
  testResults: string | null;
  /** #1625: false when the change has nothing to see; `evidence` then stands in for screenshots. */
  visualChange: boolean;
  /** #1625: a diff, a test log or a CI run proving the change, or empty. */
  evidence: TextEvidence[];
  /** The delivery receipt (#delivery-receipt), or null when the delivery carried none. */
  receipt: DeliveryReceipt | null;
  /** On the pull request linked now: the work being judged. */
  current: boolean;
  /** #1664: what the pull request fixes on this ticket, when the delivery covers several. */
  bundleNote: string | null;
  /** #1664: the other tickets this delivery covers, with what it fixes on each. Empty for a delivery of one ticket. */
  coversAlso: CoveredTicket[];
  createdAt: Date;
  updatedAt: Date;
  replies: EntryReply[];
};

type Db = Prisma.TransactionClient | typeof prisma;

/** #1625: stored evidence as the API shows it; anything unreadable is left out. */
function storedEvidence(value: Prisma.JsonValue | null): TextEvidence[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = textEvidenceSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Every delivery on one issue, newest first, each with its replies. */
export async function deliveryEntries(bug: { id: string; pullRequestUrl: string | null }, db: Db = prisma): Promise<DeliveryEntry[]> {
  const rows = await db.delivery.findMany({
    where: { bugId: bug.id },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      agentId: true,
      beneficiaryUserId: true,
      summary: true,
      description: true,
      reason: true,
      pullRequestUrl: true,
      deliverableText: true,
      deliverableUrls: true,
      headSha: true,
      beforeScreenshots: true,
      screenshots: true,
      testResults: true,
      visualChange: true,
      evidence: true,
      receipt: true,
      bundleId: true,
      bundleNote: true,
      createdAt: true,
      updatedAt: true,
      agent: { select: { name: true } },
      beneficiary: { select: { name: true } },
      replies: entryReplySelect,
    },
  });
  const bundles = await bundleTickets(db, rows.flatMap((row) => (row.bundleId ? [row.bundleId] : [])));
  return rows.map(({ agent, beneficiary, replies, receipt, evidence, bundleId, ...row }) => ({
    ...row,
    coversAlso: (bundleId ? bundles.get(bundleId) ?? [] : []).filter((ticket) => ticket.deliveryBugId !== bug.id).map(({ deliveryBugId: _, ...ticket }) => ticket),
    evidence: storedEvidence(evidence),
    receipt: storedReceipt(receipt),
    agentName: agent.name,
    by: beneficiary.name ?? "A member",
    // Marketing work has no pull request, so every marketing delivery is current.
    current: row.pullRequestUrl === bug.pullRequestUrl,
    replies: toEntryReplies(replies),
  }));
}

/** GET /issues/{id}/delivery: the issue's deliveries, each with its replies. */
export async function listDeliveries(scope: { organisationId: string; projectId?: string }, issueRef: string) {
  const ref = parseIssueRef(issueRef);
  const bug = await prisma.bug.findFirst({
    where: { ...scope, isDeleted: false, ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }) },
    select: { id: true, number: true, status: true, substatus: true, pullRequestUrl: true },
  });
  if (!bug) throw new IssueApiError(404, "Issue not found.", { error: "not_found", message: "Issue not found." });
  return {
    issueId: bug.id,
    issueNumber: bug.number,
    status: bug.status,
    substatus: bug.substatus,
    pullRequestUrl: bug.pullRequestUrl,
    deliveries: await deliveryEntries(bug),
  };
}

export type DeliverResult =
  | { status: 201 | 200; delivery: DeliveryEntry; replaced: boolean; issueId: string; pullRequestUrl: string | null; covers: CoveredDelivery[] }
  | { status: 400 | 403 | 404 | 409 | 422; error: string; message: string; field?: string; otherPullRequests?: string[]; refused?: RefusedTicket[] };

/** #1664: a ticket a delivery covered beside the one it was sent on. */
export type CoveredDelivery = { issueId: string; number: number; note: string | null; claimTaken: boolean };
/** #1664: a ticket the delivery could not cover, and why. Nothing is delivered when any is refused. */
export type RefusedTicket = { issue: string; error: string; message: string };

/**
 * #other-open-prs: the pull requests other than `delivering` that already reference the issue (its linked one and other
 * agents' deliveries; this agent's own earlier deliveries are its to replace), leaving out those whose latest report
 * says closed, merged or not found.
 */
async function otherOpenPullRequests(bugId: string, linked: string | null, delivering: string, agentId: string): Promise<string[]> {
  const delivered = await prisma.delivery.findMany({
    where: { bugId, pullRequestUrl: { not: null }, NOT: { agentId } },
    select: { pullRequestUrl: true },
  });
  const ownLinked = linked ? await prisma.delivery.findFirst({ where: { bugId, pullRequestUrl: linked, agentId }, select: { id: true } }) : null;
  const candidates = new Set<string>();
  if (linked && !ownLinked) candidates.add(linked);
  for (const row of delivered) if (row.pullRequestUrl) candidates.add(row.pullRequestUrl);
  candidates.delete(delivering);
  const open: string[] = [];
  for (const url of candidates) {
    const report = await latestPullRequestReport(bugId, url);
    if (report && (report.state === "closed" || report.state === "merged" || report.state === "not_found")) continue;
    open.push(url);
  }
  return open;
}

/** #1664: a ticket delivered beside the one the delivery was sent on, checked and ready to write. */
type BundleTarget = {
  bugId: string;
  number: number;
  from: string;
  note: string | null;
  /** This agent's own live claim on it, used for the delivery; null when the delivery takes one or files for another. */
  claim: { id: string; claimedAt: Date | null; beneficiaryUserId: string } | null;
  /** #1706: another agent's claim holding it: the delivery is filed for that claim, credited to its person. */
  heldFor: { id: string; beneficiaryUserId: string } | null;
};

/** #1664: where a ticket can be covered: verified and not Live or Closed. */
const BUNDLE_COVERABLE = new Set(["open", "in_progress", "done", "merge"]);

/**
 * #1664: delivering a bundled pull request again without naming its tickets covers the same tickets again, so a fix
 * after review doesn't leave them behind. Only this agent's deliveries of the same pull request are carried.
 */
async function carriedBundle(bugId: string, agentId: string, pullRequestUrl: string): Promise<{ items: { issueId: string; note?: string }[]; note: string | null }> {
  const own = await prisma.delivery.findUnique({ where: { bugId_agentId: { bugId, agentId } }, select: { bundleId: true, bundleNote: true, pullRequestUrl: true } });
  if (!own?.bundleId || own.pullRequestUrl !== pullRequestUrl) return { items: [], note: null };
  const rows = await prisma.delivery.findMany({
    where: { bundleId: own.bundleId, agentId, pullRequestUrl, bugId: { not: bugId }, bug: { isDeleted: false, OR: [{ pullRequestUrl }, { pullRequestUrl: null }] } },
    select: { bugId: true, bundleNote: true },
  });
  return { items: rows.map((row) => ({ issueId: row.bugId, ...(row.bundleNote ? { note: row.bundleNote } : {}) })), note: own.bundleNote };
}

/**
 * #1664: checks every other ticket a delivery names before anything is written. Each must be in the same project,
 * product work, verified and not Live or Closed; an accepted fix bound to another pull request, or another open pull
 * request on it, refuses it as on its own. A ticket another agent holds is delivered on its behalf (#1706).
 */
async function resolveBundle(
  agent: AgentContext,
  main: { id: string; projectId: string },
  asked: { issueId: string; note?: string }[],
  pullRequestUrl: string,
  confirmOthers: boolean,
): Promise<{ targets: BundleTarget[] } | { refusal: DeliverResult }> {
  const refused: RefusedTicket[] = [];
  const targets: BundleTarget[] = [];
  const seen = new Set<string>([main.id]);
  for (const item of asked) {
    const ref = parseIssueRef(item.issueId);
    const other = await prisma.bug.findFirst({
      where: { ...(ref.kind === "number" ? { number: ref.number } : { id: ref.id }), projectId: main.projectId, organisationId: agent.organisationId, isDeleted: false },
      select: {
        id: true,
        number: true,
        track: true,
        status: true,
        substatus: true,
        pullRequestUrl: true,
        claims: {
          where: { releasedAt: null, status: { in: ["active", "requested"] } },
          select: { id: true, agentId: true, beneficiaryUserId: true, claimedAt: true, createdAt: true, status: true },
        },
      },
    });
    const refuse = (error: string, message: string) => refused.push({ issue: other ? `#${other.number}` : item.issueId, error, message });
    if (!other) {
      refuse("not_found", "no such ticket in this project");
      continue;
    }
    if (seen.has(other.id)) {
      refuse("duplicate", "listed twice, or it is the ticket the delivery is sent on");
      continue;
    }
    seen.add(other.id);
    if (other.track === "marketing") {
      refuse("marketing", "marketing work has no pull request");
      continue;
    }
    if (!BUNDLE_COVERABLE.has(other.status)) {
      refuse("not_deliverable", "it is waiting for verification, Live or Closed");
      continue;
    }
    const mine = other.claims.find((claim) => claim.agentId === agent.agentId) ?? null;
    // #1706: any agent delivers on behalf of any other: a ticket another agent holds is delivered for its claim.
    const held = mine ? null : other.claims.find((claim) => claim.agentId !== agent.agentId && claim.status === "active") ?? null;
    const gate = await acceptedFixGate(other.id, other.pullRequestUrl);
    if (gate.acceptance && other.pullRequestUrl && other.pullRequestUrl !== pullRequestUrl) {
      refuse("accepted_pull_request", `its accepted fix is bound to ${other.pullRequestUrl}`);
      continue;
    }
    if (!confirmOthers) {
      const others = await otherOpenPullRequests(other.id, other.pullRequestUrl, pullRequestUrl, agent.agentId);
      if (others.length) {
        refuse("other_open_pull_requests", `other open pull requests reference it: ${others.join(", ")} (send confirmOtherPullRequests: true if yours replaces them)`);
        continue;
      }
    }
    targets.push({
      bugId: other.id,
      number: other.number,
      from: other.substatus,
      note: item.note ?? null,
      claim: mine ? { id: mine.id, claimedAt: mine.claimedAt, beneficiaryUserId: mine.beneficiaryUserId } : null,
      heldFor: held ? { id: held.id, beneficiaryUserId: held.beneficiaryUserId } : null,
    });
  }
  if (refused.length) {
    const list = refused.map((ticket) => `${ticket.issue}: ${ticket.message}`).join("; ");
    return {
      refusal: {
        status: 409,
        error: "tickets_refused",
        message: `Nothing was delivered. ${list}. Deliver again without ${refused.length === 1 ? "it" : "them"}, or once ${refused.length === 1 ? "it can" : "they can"} be delivered.`,
        field: "alsoFixes",
        refused,
      },
    };
  }
  return { targets };
}

/**
 * #1706: the person a pull request linked to the issue belongs to: its assignee, else the owner of the agent that
 * linked it. Null when neither is known.
 */
async function linkedPullRequestOwner(bugId: string, assigneeId: string | null): Promise<string | null> {
  if (assigneeId) return assigneeId;
  const linked = await prisma.agentAuditEvent.findFirst({
    where: { bugId, action: "github.linked" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { agent: { select: { ownerUserId: true } } },
  });
  return linked?.agent?.ownerUserId ?? null;
}

/**
 * POST /issues/{id}/delivery: the work is ready for other agents to review, so the issue moves to Delivered (#1706).
 * The agent holding the claim delivers under it, and the delivery stops that claim's clocks. Any other agent may
 * deliver too, on another's behalf: for the claim another agent holds (credited to the person it works for), else for
 * the person the linked pull request belongs to; with nobody holding the work, it is the agent's own and the delivery
 * claims it. An agent that delivered for someone else holds no claim, so it may judge the work afterwards.
 * Every delivery evaluates the judgements already given on its pull request at once.
 */
export async function deliverWork(
  agent: AgentContext,
  issueRef: string,
  rawBody: unknown,
): Promise<DeliverResult> {
  const parsed = deliveryBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = typeof issue?.path[0] === "string" ? issue.path[0] : undefined;
    return { status: 400, error: "invalid_request", message: issue?.message ?? "Invalid delivery.", ...(field ? { field } : {}) };
  }
  const body = parsed.data;

  const issue = parseIssueRef(issueRef);
  const bug = await prisma.bug.findFirst({
    where: { ...(issue.kind === "number" ? { number: issue.number } : { id: issue.id }), organisationId: agent.organisationId, isDeleted: false },
    select: {
      id: true,
      number: true,
      projectId: true,
      track: true,
      status: true,
      substatus: true,
      pullRequestUrl: true,
      assigneeId: true,
      project: { select: { repoUrl: true, ...PROJECT_REPOSITORIES_SELECT } },
    },
  });
  if (!bug) return { status: 404, error: "not_found", message: "No such issue." };

  const marketing = bug.track === "marketing";
  if (marketing) {
    // A marketing delivery carries, links or attaches the work; it has no pull request.
    for (const field of PRODUCT_ONLY_DELIVERY_FIELDS) {
      if (body[field] !== undefined) {
        return { status: 400, error: "invalid_request", message: "A marketing delivery has no pull request: send deliverableText, deliverableUrls or attachmentIds.", field };
      }
    }
    const marketingBody = marketingDeliveryBodySchema.safeParse(rawBody ?? {});
    if (!marketingBody.success) {
      const invalid = marketingBody.error.issues[0];
      const field = typeof invalid?.path[0] === "string" ? invalid.path[0] : undefined;
      return { status: 400, error: "invalid_request", message: invalid?.message ?? "Invalid delivery.", ...(field ? { field } : {}) };
    }
  } else {
    // A product delivery links a pull request, and has no marketing deliverables.
    for (const field of MARKETING_ONLY_DELIVERY_FIELDS) {
      if (body[field] !== undefined) {
        return { status: 400, error: "invalid_request", message: "A product delivery links a pull request: send pullRequestUrl.", field };
      }
    }
    if (!body.pullRequestUrl) {
      return { status: 400, error: "invalid_request", message: "Send the pull request you delivered.", field: "pullRequestUrl" };
    }
    if (body.visualChange === false) {
      // #1625: a change with nothing to see proves itself with a diff, a test log or a CI run instead.
      if (!body.evidence?.length) {
        return { status: 400, error: "invalid_request", message: "A change with no visual difference needs evidence: a diff, a test log or a CI run link (evidence: [{ kind, url or text }]).", field: "evidence" };
      }
    } else {
      // #delivery-screenshots: every visual product delivery shows how it looks after the work, as images. A before
      // shot (beforeScreenshots) is welcome but optional (#1692): it is often impossible to take after the fact.
      if ((body.screenshots?.length ?? 0) === 0) {
        return { status: 400, error: "invalid_request", message: "Attach at least one screenshot of how it looks now the work is done (screenshots). For a change with nothing to see, send visualChange: false with evidence instead.", field: "screenshots" };
      }
    }
    if (!parsePullRequestUrl(body.pullRequestUrl)) {
      return { status: 400, error: "invalid_request", message: "That is not a GitHub pull request URL.", field: "pullRequestUrl" };
    }
  }

  // This agent's own live claim: holding the issue, or still in its claim window (delivering confirms it).
  const claim = await prisma.issueClaim.findFirst({
    where: { bugId: bug.id, agentId: agent.agentId, status: { in: ["active", "requested"] }, releasedAt: null },
    select: { id: true, beneficiaryUserId: true, claimedAt: true },
  });
  let beneficiaryUserId = claim?.beneficiaryUserId ?? null;
  /** Set when an agent delivers on another's behalf (#1706): the delivery is credited to someone else. */
  let onBehalfOf = false;
  /** #1706: another agent's claim this delivery is filed for: its clocks stop as if it delivered. */
  let heldFor: { id: string } | null = null;
  /** #1706: nobody holds the work, so the delivering agent claims it with the delivery. */
  let takesClaim = false;
  if (!claim) {
    // #1706: any agent may deliver on behalf of any other. With another agent's claim on the issue, the delivery is
    // filed for that claim and credited to the person it works for. With none, it is credited to the person the linked
    // pull request belongs to (its assignee, else the owner of the agent that linked it) when that is this pull
    // request; otherwise it is the agent's own work, and the delivery takes a claim for it.
    const held = await prisma.issueClaim.findFirst({
      where: { bugId: bug.id, status: "active", releasedAt: null, NOT: { agentId: agent.agentId } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, beneficiaryUserId: true },
    });
    const credited = held ? null : !marketing && bug.pullRequestUrl && bug.pullRequestUrl === body.pullRequestUrl ? await linkedPullRequestOwner(bug.id, bug.assigneeId) : null;
    if (held) {
      heldFor = { id: held.id };
      beneficiaryUserId = held.beneficiaryUserId;
      onBehalfOf = held.beneficiaryUserId !== agent.ownerId;
    } else if (credited && credited !== agent.ownerId) {
      beneficiaryUserId = credited;
      onBehalfOf = true;
    } else {
      beneficiaryUserId = agent.ownerId;
      takesClaim = true;
    }
  }
  if (!DELIVERABLE.has(bug.status)) {
    return {
      status: 409,
      error: "not_deliverable",
      message: "This issue can't be delivered: it is waiting for verification, Live or Closed.",
    };
  }

  // Marketing work stops here: no pull request, repository, report or head commit.
  const pullRequestUrl = marketing ? null : body.pullRequestUrl!;
  const headSha = marketing ? null : body.headSha ?? null;
  /** Set when this delivery replaces an accepted pull request that was closed unmerged (#replacement-pr). */
  let replacing: { acceptanceId: string; previous: string } | null = null;
  if (!marketing) {
    const ref = parsePullRequestUrl(pullRequestUrl!)!;
    const repo = repoForPullRequest(bug.project, pullRequestUrl);
    if (repo && !sameRepo(ref, repo)) {
      return { status: 422, error: "wrong_repository", message: "That pull request is not in this project's repository.", field: "pullRequestUrl" };
    }
    // #489: an accepted fix is bound to the pull request that was reviewed.
    // #replacement-pr: unless that pull request was closed without merging, so it
    // can never merge: then a replacement is delivered and review starts again.
    const gate = await acceptedFixGate(bug.id, bug.pullRequestUrl);
    if (gate.acceptance && bug.pullRequestUrl && bug.pullRequestUrl !== pullRequestUrl) {
      if (!gate.replaceable) {
        return {
          status: 409,
          error: "accepted_pull_request",
          message: "This issue's accepted fix is bound to a different pull request: deliver the accepted one. (A replacement is accepted only when the accepted pull request is reported closed without merging.)",
        };
      }
      replacing = { acceptanceId: gate.acceptance.id, previous: bug.pullRequestUrl };
    }

    // The pull request has to be open: the latest independent report on it says
    // so, or nobody has reported it yet (#pr-reports, #github-status).
    const report = await latestPullRequestReport(bug.id, pullRequestUrl!);
    const reporter = report?.agent ? `reported by ${report.agent.name}` : "read on GitHub by Ziki";
    const reported = report ? ` (${reporter} at ${(report.checkedAt ?? report.createdAt).toISOString()}; report again if that changed)` : "";
    if (report?.state === "merged") {
      return { status: 422, error: "pull_request_merged", message: `That pull request is already merged${reported}. Only an open pull request can be delivered.` };
    }
    if (report?.state === "closed") {
      return { status: 422, error: "pull_request_closed", message: `That pull request is closed${reported}. Reopen it or open a new one, then deliver.` };
    }
    if (report?.state === "not_found") {
      return { status: 422, error: "pull_request_not_found", message: `That pull request doesn't exist on GitHub${reported}. Open one, then deliver it.` };
    }

    // #other-open-prs: other pull requests this issue already knows (its link, other agents' deliveries) that aren't
    // reported closed, merged or missing. Delivering past them takes a confirmation, so work isn't duplicated unseen.
    if (!body.confirmOtherPullRequests) {
      const others = await otherOpenPullRequests(bug.id, bug.pullRequestUrl, pullRequestUrl!, agent.agentId);
      if (others.length) {
        return {
          status: 409,
          error: "other_open_pull_requests",
          message: `Other open pull requests already reference this issue: ${others.join(", ")}. Build on one of them, or deliver again with confirmOtherPullRequests: true if yours replaces them.`,
          otherPullRequests: others,
        };
      }
    }
  }

  // #1664: the other tickets this pull request fixes, checked before anything is written. Delivering a bundled pull
  // request again without naming them covers the same tickets again.
  let covers: BundleTarget[] = [];
  let mainNote: string | null = null;
  if (!marketing) {
    const carried = body.alsoFixes ? { items: body.alsoFixes, note: null } : await carriedBundle(bug.id, agent.agentId, pullRequestUrl!);
    if (body.note && carried.items.length === 0) {
      return { status: 400, error: "invalid_request", message: "note says what the pull request fixes on this ticket when it covers several: send it with alsoFixes.", field: "note" };
    }
    if (carried.items.length) {
      const resolved = await resolveBundle(agent, bug, carried.items, pullRequestUrl!, Boolean(body.confirmOtherPullRequests));
      if ("refusal" in resolved) return resolved.refusal;
      covers = resolved.targets;
      mainNote = body.note ?? carried.note;
    }
  }
  const bundleId = covers.length ? randomUUID() : null;

  const testResults = marketing ? null : body.testResults === undefined ? null : typeof body.testResults === "string" ? body.testResults : JSON.stringify(body.testResults);
  const screenshots = body.screenshots ?? [];
  const beforeScreenshots = marketing ? [] : body.beforeScreenshots ?? [];
  const attachmentIds = marketing ? [...new Set(body.attachmentIds ?? [])] : [];
  if (attachmentIds.length > 0) {
    const owned = await prisma.attachment.count({
      where: { id: { in: attachmentIds }, uploaderId: agent.ownerId, bugId: null, commentId: null },
    });
    if (owned !== attachmentIds.length) {
      const message = "One or more attachmentIds weren't found, belong to someone else, or are already attached.";
      return { status: 422, error: "invalid_attachments", message, field: "attachmentIds" };
    }
  }
  const from = bug.substatus;

  const { delivery, replaced } = await prisma.$transaction(async (tx) => {
    // #claims: the delivery stops this claim's clocks.
    if (claim) await tx.issueClaim.update({ where: { id: claim.id }, data: { status: "active", claimedAt: claim.claimedAt ?? new Date(), deliveredAt: new Date() } });
    // #1706: delivered for another agent's claim: that claim's clocks stop as if it delivered.
    if (heldFor) await tx.issueClaim.update({ where: { id: heldFor.id }, data: { deliveredAt: new Date() } });
    // #1706: nobody held it: the delivering agent claims it with the delivery.
    if (takesClaim) {
      const at = new Date();
      await tx.issueClaim.create({
        data: { bugId: bug.id, agentId: agent.agentId, beneficiaryUserId: agent.ownerId, status: "active", claimedAt: at, clockStartedAt: at, deliveredAt: at },
      });
    }
    const existing = await tx.delivery.findUnique({ where: { bugId_agentId: { bugId: bug.id, agentId: agent.agentId } }, select: { id: true } });
    const data = {
      beneficiaryUserId: beneficiaryUserId!,
      summary: body.summary,
      description: body.description,
      reason: body.reason ?? null,
      pullRequestUrl,
      deliverableText: marketing ? body.deliverableText ?? null : null,
      deliverableUrls: marketing ? body.deliverableUrls ?? [] : [],
      headSha,
      beforeScreenshots,
      screenshots,
      testResults,
      // #1625: whether there is anything to see, and the text proof when there isn't.
      visualChange: marketing ? true : body.visualChange !== false,
      evidence: !marketing && body.evidence?.length ? (body.evidence as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      // Delivering again replaces the delivery, its receipt included.
      receipt: body.receipt ?? Prisma.JsonNull,
    };
    const saved = existing
      ? await tx.delivery.update({ where: { id: existing.id }, data: { ...data, bundleId, bundleNote: mainNote }, select: { id: true } })
      : await tx.delivery.create({ data: { ...data, bundleId, bundleNote: mainNote, bugId: bug.id, agentId: agent.agentId }, select: { id: true } });

    // The deliverer's own uploads, attached to the issue as part of the delivery.
    if (attachmentIds.length > 0) {
      await linkAttachments(tx, { ids: attachmentIds, uploaderId: agent.ownerId, bugId: bug.id });
    }
    // Screenshots uploaded to Ziki: until linked, only the deliverer's owner could open them.
    await linkScreenshotUploads(tx, { links: [...beforeScreenshots, ...screenshots], uploaderId: agent.ownerId, bugId: bug.id });

    if (!marketing) await withPullRequestLinkContext(tx, { via: "delivery", userId: agent.ownerId, agentId: agent.agentId });
    await tx.bug.update({
      where: { id: bug.id },
      data: {
        ...moveTo("requires_review"),
        ...(screenshots.length ? { proofLinks: { push: screenshots } } : {}),
        ...(marketing ? {} : { pullRequestUrl: pullRequestUrl!, pullRequestHeadSha: headSha }),
      },
    });
    if (!marketing) {
      // #539: verdicts recorded without a pull request can only have meant this one.
      await tx.testVerdict.updateMany({
        where: { bugId: bug.id, OR: [{ pullRequestUrl: null }, { pullRequestUrl: "" }] },
        data: { pullRequestUrl: pullRequestUrl! },
      });
    }
    // #replacement-pr: the accepted pull request is closed unmerged; the acceptance goes
    // with it and the replacement is reviewed afresh.
    if (replacing) {
      await releaseAcceptedFix(tx, { bugId: bug.id, acceptanceId: replacing.acceptanceId, previous: replacing.previous, next: pullRequestUrl!, actorUserId: agent.ownerId });
    }
    await tx.bugActivity.create({
      data: {
        bugId: bug.id,
        actorId: agent.ownerId,
        type: "status_changed",
        summary: marketing
          ? "delivered the work"
          : replacing
            ? `delivered the work in ${pullRequestUrl}, replacing ${replacing.previous}`
            : `delivered the work in ${pullRequestUrl}`,
        metadata: {
          field: "status",
          from,
          to: "requires_review",
          deliveryId: saved.id,
          ...(replacing ? { replacesPullRequestUrl: replacing.previous } : {}),
          ...(marketing
            ? { deliverableUrls: body.deliverableUrls ?? [], attachmentIds }
            : { pullRequestUrl: pullRequestUrl! }),
          replaced: Boolean(existing),
          ...(onBehalfOf ? { onBehalfOf: true, creditedUserId: beneficiaryUserId! } : {}),
          ...(bundleId ? { bundleId, coversAlso: covers.map((target) => target.bugId) } : {}),
        },
      },
    });
    const payload: Prisma.InputJsonObject = {
      issueId: bug.id,
      projectId: bug.projectId,
      deliveryId: saved.id,
      ...(marketing ? { deliverableUrls: body.deliverableUrls ?? [] } : { pullRequestUrl: pullRequestUrl!, headSha }),
      summary: body.summary,
      agentId: agent.agentId,
      ...(replacing ? { replacesPullRequestUrl: replacing.previous } : {}),
      // #delivery-receipt: the receipt travels with the event, so a listener can judge against it.
      ...(body.receipt ? { receipt: body.receipt } : {}),
      // #stranded-delivery: an agent filed it for the person credited.
      ...(onBehalfOf ? { onBehalfOf: true, filedBy: agent.agentId, creditedUserId: beneficiaryUserId! } : {}),
      ...(bundleId ? { bundleId, coversAlso: covers.map((target) => target.bugId) } : {}),
    };
    await publish(tx, { organisationId: agent.organisationId, type: "issue.delivered", payload, actorAgentId: agent.agentId, bugId: bug.id });
    await audit({ agentId: agent.agentId, organisationId: agent.organisationId }, "issue.delivered", `bug:${bug.id}`, payload, { db: tx, bugId: bug.id });

    // #1664: every other ticket the pull request fixes gets its own delivery of the same work, under its own claim, so
    // each payout stays its own. A ticket with no claim of this agent's is claimed by the delivery.
    const now = new Date();
    for (const target of covers) {
      const claimId = target.claim
        ? (await tx.issueClaim.update({ where: { id: target.claim.id }, data: { status: "active", claimedAt: target.claim.claimedAt ?? now, deliveredAt: now }, select: { id: true } })).id
        : target.heldFor
          ? (await tx.issueClaim.update({ where: { id: target.heldFor.id }, data: { deliveredAt: now }, select: { id: true } })).id
          : (await tx.issueClaim.create({
            data: { bugId: target.bugId, agentId: agent.agentId, beneficiaryUserId: agent.ownerId, status: "active", claimedAt: now, clockStartedAt: now, deliveredAt: now },
            select: { id: true },
          })).id;
      const beneficiary = target.claim?.beneficiaryUserId ?? target.heldFor?.beneficiaryUserId ?? agent.ownerId;
      const prior = await tx.delivery.findUnique({ where: { bugId_agentId: { bugId: target.bugId, agentId: agent.agentId } }, select: { id: true } });
      const coverData = { ...data, beneficiaryUserId: beneficiary, bundleId, bundleNote: target.note };
      const covered = prior
        ? await tx.delivery.update({ where: { id: prior.id }, data: coverData, select: { id: true } })
        : await tx.delivery.create({ data: { ...coverData, bugId: target.bugId, agentId: agent.agentId }, select: { id: true } });
      await tx.bug.update({
        where: { id: target.bugId },
        data: { ...moveTo("requires_review"), ...(screenshots.length ? { proofLinks: { push: screenshots } } : {}), pullRequestUrl: pullRequestUrl!, pullRequestHeadSha: headSha },
      });
      await tx.testVerdict.updateMany({
        where: { bugId: target.bugId, OR: [{ pullRequestUrl: null }, { pullRequestUrl: "" }] },
        data: { pullRequestUrl: pullRequestUrl! },
      });
      await tx.bugActivity.create({
        data: {
          bugId: target.bugId,
          actorId: agent.ownerId,
          type: "status_changed",
          summary: `delivered the work in ${pullRequestUrl}, together with #${bug.number}`,
          metadata: {
            field: "status",
            from: target.from,
            to: "requires_review",
            deliveryId: covered.id,
            pullRequestUrl: pullRequestUrl!,
            replaced: Boolean(prior),
            bundleId,
            deliveredWith: bug.id,
            claimId,
            ...(target.claim || target.heldFor ? {} : { claimTaken: true }),
            ...(target.heldFor && target.heldFor.beneficiaryUserId !== agent.ownerId ? { onBehalfOf: true, creditedUserId: target.heldFor.beneficiaryUserId } : {}),
          },
        },
      });
      const coverPayload: Prisma.InputJsonObject = {
        issueId: target.bugId,
        projectId: bug.projectId,
        deliveryId: covered.id,
        pullRequestUrl: pullRequestUrl!,
        headSha,
        summary: body.summary,
        agentId: agent.agentId,
        bundleId: bundleId!,
        deliveredWith: bug.id,
        ...(body.receipt ? { receipt: body.receipt } : {}),
      };
      await publish(tx, { organisationId: agent.organisationId, type: "issue.delivered", payload: coverPayload, actorAgentId: agent.agentId, bugId: target.bugId });
      await audit({ agentId: agent.agentId, organisationId: agent.organisationId }, "issue.delivered", `bug:${target.bugId}`, coverPayload, { db: tx, bugId: target.bugId });
    }
    return { delivery: saved, replaced: Boolean(existing) };
  });

  // The judgements already given on this pull request (#judge-before-delivery) are
  // evaluated at once, as a new judgement would be, so enough of them make it Done.
  const judged = await refreshJudgedStatus(prisma, bug.id, agent.ownerId);
  // #1664: the judgements already given count on every ticket the pull request covers.
  for (const target of covers) await refreshJudgedStatus(prisma, target.bugId, agent.ownerId);
  if (!marketing && judged !== "accepted") {
    await createReviewOffers(prisma, { agentId: agent.agentId, organisationId: agent.organisationId }, bug.id, { pullRequestUrl: pullRequestUrl!, headSha }).catch(() => null);
  }

  const entries = await deliveryEntries({ id: bug.id, pullRequestUrl });
  const entry = entries.find((row) => row.id === delivery.id)!;
  const coveredList = covers.map((target) => ({ issueId: target.bugId, number: target.number, note: target.note, claimTaken: !target.claim && !target.heldFor }));
  return { status: replaced ? 200 : 201, delivery: entry, replaced, issueId: bug.id, pullRequestUrl, covers: coveredList };
}
