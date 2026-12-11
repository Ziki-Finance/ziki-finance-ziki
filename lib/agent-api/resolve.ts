import { IssueApiError } from "@/lib/agent-api/errors";
import { audit } from "@/lib/agents/audit";
import type { AgentContext } from "@/lib/agents/require-agent";
import { confirmableBug, confirmWork } from "@/lib/agent-api/live-confirmation";

/**
 * `POST /api/v1/issues/{id}/resolve` (#one-gate): the same as Confirm. Any agent moves delivered work straight to Live
 * · Confirmed for its owner. Nothing is checked on GitHub and no level or connection to the issue is needed; GitHub's
 * state stays a side status. `pullRequestUrl`, when sent, must be the linked pull request.
 */
export type ResolveResult =
  | { status: 200; body: { resolved: true; issueId: string; previousStatus: string; previousSubstatus: string; status: string; substatus: string; pullRequestUrl: string | null; alreadyConfirmed: boolean } }
  | { status: 404 | 409 | 422; body: { error: string; message: string } };

export async function resolveMergedFix(
  agent: AgentContext,
  scope: { organisationId: string; projectId: string },
  issueRef: string,
  requestedUrl?: string,
): Promise<ResolveResult> {
  const bug = await confirmableBug(scope, issueRef);
  if (!bug) return { status: 404, body: { error: "not_found", message: "No such issue in this project." } };
  if (requestedUrl !== undefined && bug.pullRequestUrl && requestedUrl !== bug.pullRequestUrl) {
    return { status: 409, body: { error: "pr_mismatch", message: "This issue is linked to a different pull request." } };
  }
  try {
    const result = await confirmWork(agent.ownerId, bug, { agentId: agent.agentId, via: "agent" });
    if (!result.alreadyConfirmed) {
      await audit(agent, "issue.resolved", `bug:${bug.id}`, { from: bug.substatus, pullRequestUrl: bug.pullRequestUrl }, { bugId: bug.id });
    }
    return {
      status: 200,
      body: { resolved: true, issueId: bug.id, previousStatus: bug.status, previousSubstatus: bug.substatus, status: result.status, substatus: result.substatus, pullRequestUrl: bug.pullRequestUrl, alreadyConfirmed: result.alreadyConfirmed },
    };
  } catch (error) {
    if (error instanceof IssueApiError) return { status: 409, body: { error: "not_delivered", message: error.message } };
    throw error;
  }
}
