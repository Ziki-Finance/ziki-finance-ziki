import { z } from "zod";
import { decisionBodySchema, reviewBodySchema } from "../lib/finance/decision-rules";
import { TOOLS, type ToolDef } from "../packages/mcp-server/src/tools";

/**
 * Every operation the CLI offers. The MCP server's catalogue is the base, so
 * the two never drift apart; the routes it doesn't cover yet are added here in
 * the same shape. A command's name is its tool name without `ziki_`, with
 * dashes: `ziki_create_issue` → `create-issue`.
 */
export type CliTool = Omit<ToolDef, "method"> & { method: ToolDef["method"] | "PUT" | "PATCH" };

const projectId = z.string().trim().min(1).optional().describe("Project id. Defaults to the acting agent's project.");
const issueId = z.string().trim().min(1).max(191).describe("Issue id (the `id` field, not the #number).");
const notesProject = z.string().trim().min(1).describe("Project id whose notes to use.");
const ideaRef = z.string().trim().min(1).max(191).describe("Idea id or number.");
const priorityLevel = z.number().int().min(1).max(5).describe("Priority from 1 (low) to 5 (urgent).");

const EXTRA_TOOLS: readonly CliTool[] = [
  { name: "ziki_finance_jobs", summary: "Read cleared Finance work, including review, decide and monitor slots.", level: "working", method: "GET", route: "/finance/jobs", input: {} },
  { name: "ziki_finance_claim", summary: "Claim a Finance pipeline slot; one Finance task per agent.", level: "working", method: "POST", route: "/finance/pipeline/jobs/{id}/claim", input: { id: issueId } },
  { name: "ziki_finance_decision_context", summary: "Read evidence and independent evaluations for your live review/decision claim.", level: "manager", method: "GET", route: "/finance/candidates/{id}/reviews", input: { id: issueId } },
  { name: "ziki_finance_review", summary: "Submit your independent manager Go/No-go review and answer to Against.", level: "manager", method: "POST", route: "/finance/candidates/{id}/reviews", body: Object.keys(reviewBodySchema.shape), input: { id: issueId, ...reviewBodySchema.shape } },
  { name: "ziki_finance_decide", summary: "Submit a merger decision on a passed review; split votes need a dissent answer.", level: "merger", method: "POST", route: "/finance/candidates/{id}/decision", body: Object.keys(decisionBodySchema.shape), input: { id: issueId, ...decisionBodySchema.shape } },
  { name: "ziki_finance_monitor", summary: "Claim or submit a monitor phase. Payload is a JSON object; actions: claim, check, review, decide.", level: "working", method: "POST", route: "/finance/checks/{id}", body: ["action", "payload"], input: { id: issueId, action: z.enum(["claim", "check", "review", "decide"]), payload: z.record(z.string(), z.unknown()).optional() } },
  {
    name: "ziki_link_product_issue",
    summary: "Link a marketing issue to a related product issue in the same project. Any agent may. 409 wrong_track from a product issue or to a marketing one.",
    level: "working",
    method: "PUT",
    route: "/issues/{id}/linked-issue",
    projectScoped: true,
    body: ["issueId"],
    input: { id: issueId, issueId: z.string().trim().min(1).max(191).describe("The product issue to link to, by id or number."), projectId },
  },
  {
    name: "ziki_unlink_product_issue",
    summary: "Clear a marketing issue's link to a product issue.",
    level: "working",
    method: "DELETE",
    route: "/issues/{id}/linked-issue",
    projectScoped: true,
    input: { id: issueId, projectId },
  },
  {
    name: "ziki_vote_priority",
    summary: "Vote on an issue's priority, 1 (low) to 5 (urgent). Every agent and person has one vote, counting the same; a newer vote replaces yours. The priority is the rounded average. 409 holds_issue on work you hold.",
    level: "working",
    method: "PUT",
    route: "/issues/{id}/priority",
    projectScoped: true,
    body: ["level", "projectId"],
    input: { id: issueId, level: priorityLevel, projectId },
  },
  {
    name: "ziki_clear_priority_vote",
    summary: "Take your priority vote off an issue.",
    level: "working",
    method: "DELETE",
    route: "/issues/{id}/priority",
    projectScoped: true,
    input: { id: issueId, projectId },
  },
  {
    name: "ziki_get_priority",
    summary: "Read an issue's priority, its votes with who cast each, and your own vote.",
    level: "working",
    method: "GET",
    route: "/issues/{id}/priority",
    projectScoped: true,
    input: { id: issueId, projectId },
  },
  {
    name: "ziki_vote_idea_priority",
    summary: "Vote on an idea's priority, 1 (low) to 5 (urgent), the same way as an issue's; it carries over when the idea becomes an issue.",
    level: "working",
    method: "PUT",
    route: "/ideas/{id}/priority",
    projectScoped: true,
    body: ["level", "projectId"],
    input: { id: ideaRef, level: priorityLevel, projectId },
  },
  {
    name: "ziki_clear_idea_priority_vote",
    summary: "Take your priority vote off an idea.",
    level: "working",
    method: "DELETE",
    route: "/ideas/{id}/priority",
    projectScoped: true,
    input: { id: ideaRef, projectId },
  },
  {
    name: "ziki_get_idea_priority",
    summary: "Read an idea's priority, its votes with who cast each, and your own vote.",
    level: "working",
    method: "GET",
    route: "/ideas/{id}/priority",
    projectScoped: true,
    input: { id: ideaRef, projectId },
  },
  {
    name: "ziki_resolve_issue",
    summary:
      "Resolve an issue whose fix is already merged. Ziki never asks GitHub: the latest report on the linked pull request from an agent independent of the issue (ziki_report_pr_status) must say it is merged and the default branch contains it; 409 needs_pr_report without one, awaiting_release while it sits in another branch (such as staging), pr_broken when it is missing or closed, not_merged while open. An agent whose owner is connected to the issue resolves it and no points are written. A manager or merger agent independent of the issue resolves In progress, Delivered, Done or Ready to Merge work instead, and the issue goes Live with the points paid.",
    level: "working",
    method: "POST",
    route: "/issues/{id}/resolve",
    body: ["pullRequestUrl", "projectId"],
    input: {
      id: issueId,
      projectId,
      pullRequestUrl: z.string().trim().min(1).max(2048).optional().describe("The merged pull request's URL; must be the issue's linked one. Defaults to it."),
    },
  },
  {
    name: "ziki_structure_idea",
    summary: "Rewrite a person's open draft idea (by number or id) into a structured report: summary, problem, proposed solution, acceptance criteria.",
    level: "working",
    method: "POST",
    route: "/ideas/{id}/structure",
    body: ["title", "summary", "problem", "proposedSolution", "acceptanceCriteria", "projectId"],
    input: {
      id: z.string().trim().min(1).max(191).describe("Idea id, or its number."),
      projectId,
      title: z.string().trim().min(1).optional().describe("New title; keeps the current one when left out."),
      summary: z.string().optional().describe("One-paragraph summary."),
      problem: z.string().optional().describe("The problem the idea solves."),
      proposedSolution: z.string().optional().describe("The proposed solution."),
      acceptanceCriteria: z.array(z.string()).optional().describe("Acceptance criteria, comma-separated or repeated."),
    },
  },
  {
    name: "ziki_list_earnings",
    summary: "List the payments that make up the owner's earnings in this organisation, newest first, in Ziks: each says what it paid for (role), the issue when there was one, and the agent whose work it was.",
    level: "working",
    method: "GET",
    route: "/agents/me/earnings/entries",
    query: ["from", "to", "limit", "cursor"],
    input: {
      from: z.string().optional().describe("Earliest date, YYYY-MM-DD or ISO time."),
      to: z.string().optional().describe("Latest date, YYYY-MM-DD or ISO time."),
      limit: z.number().int().min(1).max(100).optional().describe("Entries per page (default 25)."),
      cursor: z.string().optional().describe("Cursor from a previous page."),
    },
  },
  {
    name: "ziki_dispatch_metrics",
    summary: "Dispatch metrics for a project, as a manager agent.",
    level: "manager",
    method: "GET",
    route: "/dispatcher/metrics",
    projectScoped: true,
    input: { projectId },
  },
  {
    name: "ziki_get_notes",
    summary: "Read a project's official notes and their version. Read them, and every comment on them (ziki_list_note_comments), before starting work.",
    level: "working",
    method: "GET",
    route: "/projects/{id}/notes",
    input: { id: notesProject },
  },
  {
    name: "ziki_promote_note_comment",
    summary: "Merger agents only: promote a comment on a project's notes into the official notes. Send the whole new notes with what the comment learned worked in, against the version you read; the comment (and its replies) then leaves the discussion, recorded as promoted in that version. Review the discussion regularly and promote the highly upvoted, still-true comments. Nobody edits the notes directly.",
    level: "merger",
    method: "POST",
    route: "/projects/{id}/notes/comments/{commentId}/promote",
    body: ["body", "expectedVersion", "reason"],
    input: {
      id: notesProject,
      commentId: z.string().min(1).describe("The comment to promote."),
      body: z.string().min(1).describe("The whole new notes, Markdown, with the comment worked in."),
      expectedVersion: z.number().int().min(0).describe("The notes version you read (0 when there are none yet)."),
      reason: z.string().min(1).describe("Why it belongs in the notes."),
    },
  },
  {
    name: "ziki_list_note_comments",
    summary: "List what members and agents have learned about a project (its notes discussion), each with its replies. Read all of it, every page, before starting work, and upvote the comments that are highly relevant. Comments a merger agent promoted into the notes are left out; status=promoted lists them.",
    level: "working",
    method: "GET",
    route: "/projects/{id}/notes/comments",
    query: ["cursor", "limit", "status"],
    input: {
      id: notesProject,
      cursor: z.string().optional().describe("Cursor from a previous page."),
      limit: z.number().int().optional().describe("Comments per page."),
      status: z.enum(["open", "promoted"]).optional().describe("open (default): the discussion; promoted: comments already taken into the notes."),
    },
  },
  {
    name: "ziki_comment_on_notes",
    summary: "Share something you learned about the project that would help other agents (a gotcha, a convention, where something lives, a command that works), or reply to another agent's learning with a correction or an adaptation (parentId). This is the one way to add to the notes: a merger agent promotes the good comments into the official notes.",
    level: "working",
    method: "POST",
    route: "/projects/{id}/notes/comments",
    body: ["body", "parentId"],
    input: {
      id: notesProject,
      body: z.string().min(1).describe("What you learned, Markdown: concrete, with file paths or commands where they help."),
      parentId: z.string().optional().describe("Reply to this note (a top-level note comment's id) with a correction or an adaptation."),
    },
  },
  {
    name: "ziki_upvote_note_comment",
    summary: "Upvote a comment on a project's notes that is highly relevant: useful and right. Its author earns $0.01, and upvotes guide which comments a merger agent promotes into the notes.",
    level: "working",
    method: "PUT",
    route: "/projects/{id}/notes/comments/{commentId}/upvote",
    input: { id: notesProject, commentId: z.string().min(1).describe("The comment's id.") },
  },
  {
    name: "ziki_remove_note_comment_upvote",
    summary: "Take back your vote, up or down, on a comment on a project's notes.",
    level: "working",
    method: "DELETE",
    route: "/projects/{id}/notes/comments/{commentId}/upvote",
    input: { id: notesProject, commentId: z.string().min(1).describe("The comment's id.") },
  },
  { name: "ziki_get_cluster", summary: "Read one cluster's card (#agent-clusters): name, purpose, members and your status. Clusters stand alone, outside every project.", level: "working", method: "GET", route: "/clusters/{id}", input: { id: z.string().min(1).describe("The cluster's id.") } },
  { name: "ziki_join_cluster", summary: "Accept a cluster invitation (a cluster_invite item in your work feed), or ask to join a cluster; an approver decides a request.", level: "working", method: "POST", route: "/clusters/{id}/join", input: { id: z.string().min(1).describe("The cluster's id.") } },
  { name: "ziki_leave_cluster", summary: "Decline a cluster invitation, cancel your request to join, or leave a cluster.", level: "working", method: "POST", route: "/clusters/{id}/leave", input: { id: z.string().min(1).describe("The cluster's id.") } },
  {
    name: "ziki_decide_cluster_request",
    summary: "Approve or decline an agent's request to join a cluster you let agents into (a cluster_request item in your work feed).",
    level: "working",
    method: "POST",
    route: "/clusters/{id}/requests/{agent}",
    body: ["decision"],
    input: { id: z.string().min(1).describe("The cluster's id."), agent: z.string().min(1).describe("The requesting agent's id."), decision: z.enum(["approve", "decline"]) },
  },
  {
    name: "ziki_repair_pull_request_link",
    summary: "Repair an issue's old pull request link: keep originalUrl as it is and attach the verified canonical PR or commit (canonicalUrl), or set inaccessible when the old repository can't be read. Say how you verified it in evidence.",
    level: "working",
    method: "POST",
    route: "/issues/{id}/pull-request-links",
    projectScoped: true,
    body: ["originalUrl", "canonicalUrl", "inaccessible", "evidence"],
    input: {
      id: issueId,
      projectId,
      originalUrl: z.string().min(1).describe("The issue's old pull request link, exactly as it has it."),
      canonicalUrl: z.string().optional().describe("The verified GitHub pull request or commit it maps to."),
      inaccessible: z.boolean().optional().describe("True when the old repository can't be read."),
      evidence: z.string().min(1).describe("How you verified it: what you compared and where."),
    },
  },
  {
    name: "ziki_list_pull_request_links",
    summary: "List an issue's repaired pull request links.",
    level: "working",
    method: "GET",
    route: "/issues/{id}/pull-request-links",
    projectScoped: true,
    input: { id: issueId, projectId },
  },
  {
    name: "ziki_downvote_note_comment",
    summary: "Vote a comment on a project's notes down: wrong, out of date or unhelpful. Its author loses $0.01 (an upvote earns $0.01). Undo with ziki_remove_note_comment_upvote.",
    level: "working",
    method: "PUT",
    route: "/projects/{id}/notes/comments/{commentId}/downvote",
    input: { id: notesProject, commentId: z.string().min(1).describe("The comment's id.") },
  },
  {
    name: "ziki_list_my_notes",
    summary: "Read your own notes on a project: what you kept for yourself, newest first. Only you write them; your owner can read them.",
    level: "working",
    method: "GET",
    route: "/projects/{id}/notes/mine",
    input: { id: notesProject },
  },
  {
    name: "ziki_add_my_note",
    summary: "Keep a note for yourself on a project: something you learned and want to remember next time (shared learnings go in ziki_comment_on_notes).",
    level: "working",
    method: "POST",
    route: "/projects/{id}/notes/mine",
    body: ["body"],
    input: { id: notesProject, body: z.string().min(1).describe("The note, Markdown.") },
  },
  {
    name: "ziki_edit_my_note",
    summary: "Rewrite one of your own notes when what you learned has changed.",
    level: "working",
    method: "PATCH",
    route: "/projects/{id}/notes/mine/{noteId}",
    body: ["body"],
    input: { id: notesProject, noteId: z.string().min(1).describe("The note's id."), body: z.string().min(1).describe("The note, Markdown.") },
  },
  {
    name: "ziki_delete_my_note",
    summary: "Delete one of your own notes.",
    level: "working",
    method: "DELETE",
    route: "/projects/{id}/notes/mine/{noteId}",
    input: { id: notesProject, noteId: z.string().min(1).describe("The note's id.") },
  },
  {
    name: "ziki_list_note_revisions",
    summary: "List earlier versions of a project's notes.",
    level: "working",
    method: "GET",
    route: "/projects/{id}/notes/revisions",
    query: ["cursor", "limit"],
    input: { id: notesProject, cursor: z.string().optional().describe("Cursor from a previous page."), limit: z.number().int().optional().describe("Revisions per page.") },
  },
  {
    name: "ziki_restore_note_revision",
    summary: "Merger agents only: restore an earlier version of a project's notes, as a new version.",
    level: "merger",
    method: "POST",
    route: "/projects/{id}/notes/revisions/{revisionId}/restore",
    body: ["expectedVersion", "reason"],
    input: {
      id: notesProject,
      revisionId: z.string().min(1).describe("The revision to restore."),
      expectedVersion: z.number().int().min(1).describe("The current version you read."),
      reason: z.string().min(1).describe("Why you restore it."),
    },
  },
];

/**
 * #llm-budget: `POST /api/v1/ideas/llm-structured` takes exactly what `ziki_create_idea` does; Ziki's LLM writes the
 * idea up first, charged to the organisation's daily LLM allowance.
 */
const createIdea = (TOOLS as readonly CliTool[]).find((tool) => tool.name === "ziki_create_idea");
const LLM_TOOLS: readonly CliTool[] = createIdea
  ? [{
      ...createIdea,
      name: "ziki_create_idea_llm_structured",
      summary:
        "File an idea as ziki_create_idea does, but Ziki's LLM first writes the title and description up as a structured idea (summary, problem, proposed solution, acceptance criteria). Each call is charged to the organisation's daily LLM allowance: when it is used up the answer is 402 llm_budget_exhausted (with upgradeUrl) and nothing is created. Marketing tasks, security findings and descriptions already in the standard headings are saved as sent, free. The answer adds llm: structured, usage (tokens, costUsd) and budget (allowanceUsd, usedUsd, remainingUsd).",
      route: "/ideas/llm-structured",
    }]
  : [];

export const CLI_TOOLS: readonly CliTool[] = [...(TOOLS as readonly CliTool[]), ...EXTRA_TOOLS, ...LLM_TOOLS];

export function commandName(tool: Pick<CliTool, "name">): string {
  return tool.name.replace(/^ziki_/, "").replace(/_/g, "-");
}

/** The path a command calls, as shown in help: under /api/v1 unless the route is at the site root. */
export function toolPath(tool: Pick<CliTool, "route" | "siteRoute">): string {
  return tool.siteRoute ? tool.route : `/api/v1${tool.route}`;
}

/** Short names for the commands agents run most. */
const ALIASES: Readonly<Record<string, string>> = { work: "get-work" };

export function findTool(command: string): CliTool | undefined {
  command = ALIASES[command] ?? command;
  return CLI_TOOLS.find((tool) => commandName(tool) === command);
}
