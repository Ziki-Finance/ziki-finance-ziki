import type { PrismaClient, Status } from "@prisma/client";
import { IssueApiError } from "@/lib/agent-api/errors";
import { parseIssueRef } from "@/lib/issue-ref";
import { issuePath } from "@/lib/issue-ref";
import { refOf } from "@/lib/project-paths";
import { absoluteUrl } from "@/lib/site-url";
import { parsePullRequestUrl } from "@/lib/github/pull-request-url";

/**
 * Lookups that need no project (#1627, #1631). Ticket numbers are one sequence per organisation (#one-number), and a
 * pull request can carry several tickets, so both answer across every project of the agent's organisation that the
 * agent may see (`db` is its client from `agentAccess`).
 */

const projectSelect = { id: true, slug: true, name: true, organisation: { select: { slug: true } } } as const;

/** Issues that are still being worked on: not Live and not Closed. */
const OPEN_STATUSES: readonly Status[] = ["open", "in_progress", "done", "merge"];

/**
 * #1627: what a ticket number names in the organisation, with its project, so an agent no longer has to try each
 * project in turn. An old idea's number names the ticket it became (#one-ticket).
 */
export async function lookupTicket(db: PrismaClient, organisationId: string, raw: string) {
  const ref = parseIssueRef(raw);
  if (ref.kind !== "number") throw new IssueApiError(400, "Give a ticket number, such as 1627 or #1627.", { error: "invalid_request", field: "number" });
  const issueSelect = { id: true, number: true, title: true, status: true, substatus: true, project: { select: projectSelect } } as const;
  // #one-ticket: an old idea number leads to the ticket it became, through its alias.
  const alias = await db.issueNumberAlias.findFirst({ where: { organisationId, number: ref.number }, select: { bugId: true } });
  const issue = await db.bug.findFirst({
    where: { organisationId, isDeleted: false, ...(alias ? { id: alias.bugId } : { number: ref.number }) },
    select: issueSelect,
  });
  if (!issue) throw new IssueApiError(404, "No ticket in this organisation has that number.", { error: "not_found", message: "No ticket in this organisation has that number." });
  return {
    kind: "issue" as const,
    number: issue.number,
    id: issue.id,
    title: issue.title,
    status: issue.status,
    substatus: issue.substatus,
    projectId: issue.project.id,
    projectSlug: issue.project.slug,
    url: absoluteUrl(issuePath(refOf(issue.project), issue.number)),
    issue: { id: issue.id, number: issue.number },
  };
}

/** `owner/name` from `?repo=`, or null; refuses anything else. */
function repoFilter(raw: string | null): { owner: string; repo: string } | null {
  if (!raw?.trim()) return null;
  const value = raw.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(value);
  if (!match) throw new IssueApiError(422, "repo must be owner/name, such as emerjent/ziki.", { error: "invalid_request", field: "repo" });
  return { owner: match[1], repo: match[2] };
}

/**
 * #1631: the tickets linked to one pull request number: the issue whose linked pull request it is, and any issue a
 * delivery named it on. Open tickets only unless `state=all`; `repo=owner/name` narrows it to one repository when
 * the organisation's projects use several.
 */
export async function issuesForPullRequest(db: PrismaClient, organisationId: string, rawNumber: string, params: URLSearchParams) {
  const number = Number(rawNumber.replace(/^#/, ""));
  if (!Number.isSafeInteger(number) || number <= 0) {
    throw new IssueApiError(400, "Give a pull request number, such as 1068.", { error: "invalid_request", field: "number" });
  }
  const state = params.get("state") ?? "open";
  if (state !== "open" && state !== "all") throw new IssueApiError(422, 'state must be "open" or "all".', { error: "invalid_request", field: "state" });
  const repo = repoFilter(params.get("repo"));
  // Any address ending in /pull/<number>, with or without /files, #… or ?…; the exact repository is checked below.
  const linked = { OR: ["", "/", "#", "?"].map((next) => (next ? { contains: `/pull/${number}${next}` } : { endsWith: `/pull/${number}` })) };
  const rows = await db.bug.findMany({
    where: {
      organisationId,
      isDeleted: false,
      ...(state === "open" ? { status: { in: [...OPEN_STATUSES] } } : {}),
      OR: [
        ...linked.OR.map((match) => ({ pullRequestUrl: { ...match, mode: "insensitive" as const } })),
        { deliveries: { some: { OR: linked.OR.map((match) => ({ pullRequestUrl: { ...match, mode: "insensitive" as const } })) } } },
      ],
    },
    orderBy: [{ number: "asc" }],
    take: 100,
    select: {
      id: true,
      number: true,
      title: true,
      status: true,
      substatus: true,
      pullRequestUrl: true,
      project: { select: projectSelect },
      deliveries: { select: { pullRequestUrl: true } },
    },
  });
  const matches = (url: string | null) => {
    const ref = parsePullRequestUrl(url);
    if (!ref || ref.number !== number) return false;
    return !repo || (ref.owner.toLowerCase() === repo.owner.toLowerCase() && ref.repo.toLowerCase() === repo.repo.toLowerCase());
  };
  const items = rows
    .map((row) => {
      const via = matches(row.pullRequestUrl) ? "linked" : row.deliveries.some((delivery) => matches(delivery.pullRequestUrl)) ? "delivery" : null;
      if (!via) return null;
      const url = matches(row.pullRequestUrl) ? row.pullRequestUrl : row.deliveries.find((delivery) => matches(delivery.pullRequestUrl))?.pullRequestUrl ?? null;
      return {
        id: row.id,
        number: row.number,
        title: row.title,
        status: row.status,
        substatus: row.substatus,
        projectId: row.project.id,
        projectSlug: row.project.slug,
        pullRequestUrl: url,
        /** `linked`: the issue's linked pull request now; `delivery`: a delivery on it named this pull request. */
        via,
        url: absoluteUrl(issuePath(refOf(row.project), row.number)),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  return { pullRequestNumber: number, repo: repo ? `${repo.owner}/${repo.repo}` : null, state, items };
}
