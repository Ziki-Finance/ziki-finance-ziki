import "server-only";
import type { JobHandler } from "@/lib/jobs/queue";
import { applyGitHubEvent, recheckMergeWaiting, type GitHubEventPayload } from "@/lib/github/events";
import { sweepInstallation } from "@/lib/github/sweep";
import { readRepositoryFileList } from "@/lib/comment-quality";

/**
 * What each background job kind the platform loop runs does (lib/jobs/queue.ts). `audio.transcribe` is not here: it
 * calls a model, so it runs only right after the request that queued it (lib/jobs/audio.ts, #ai).
 */
export const JOB_HANDLERS: Record<string, JobHandler> = {
  "github.event": async (payload) => {
    const { event, data } = payload as { event: string; data: GitHubEventPayload };
    await applyGitHubEvent(event, data);
  },
  "github.sweep": async (payload) => {
    const { installationId } = payload as { installationId: string };
    await sweepInstallation(installationId);
  },
  // #1655: one pass over work waiting to merge, queued by a migration.
  "github.merge-recheck": async () => {
    await recheckMergeWaiting();
  },
  // #1670: a repository's file list, for checking the paths comments cite.
  "github.file-list": async (payload) => {
    await readRepositoryFileList(payload as { owner: string; repo: string; installationId: string | null });
  },
};
