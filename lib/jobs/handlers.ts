import "server-only";
import type { JobHandler } from "@/lib/jobs/queue";
import { applyGitHubEvent, type GitHubEventPayload } from "@/lib/github/events";
import { sweepInstallation } from "@/lib/github/sweep";

/** What each background job kind does (lib/jobs/queue.ts). */
export const JOB_HANDLERS: Record<string, JobHandler> = {
  "github.event": async (payload) => {
    const { event, data } = payload as { event: string; data: GitHubEventPayload };
    await applyGitHubEvent(event, data);
  },
  "github.sweep": async (payload) => {
    const { installationId } = payload as { installationId: string };
    await sweepInstallation(installationId);
  },
};
