import type { Status } from "@prisma/client";

export type FixBucket = "fixing" | "fixed" | "closed";

/** What a moved finding's fix needs: its ticket. */
export type FixSource = {
  bug: { status: Status; isDeleted: boolean } | null;
};

/**
 * Where a moved finding's fix stands: `fixed` once its ticket is resolved, `closed` when the ticket was closed (turned
 * down included), otherwise `fixing`. A deleted ticket doesn't count.
 */
export function fixBucketOf(finding: FixSource): FixBucket {
  const bug = finding.bug && !finding.bug.isDeleted ? finding.bug : null;
  if (bug?.status === "resolved") return "fixed";
  if (bug?.status === "closed") return "closed";
  return "fixing";
}
