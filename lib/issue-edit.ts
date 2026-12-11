import type { Prisma } from "@prisma/client";
import { moveTo } from "@/lib/issue-substatus";
import { statusChangedSummary } from "@/lib/activity-log";

/**
 * What an edit to an issue's title or description invalidates (#867), in the edit's transaction, the one rule both
 * the web app's edit and an agent's structuring follow:
 *
 * - Confirmations: only entries given after the latest edit count (lib/issue-stage.ts reads the revision).
 * - Judgements: each one given before the edit is superseded and stops counting until its tester judges again, so a
 *   fix is judged against what the issue now asks for.
 * - An issue judged good to merge (Delivered · Verified) goes back to Delivered · Requires review, since its judgements no
 *   longer count.
 * - Pull request reports already count only on the linked pull request's current head commit (#pr-reports).
 */
export async function invalidateAfterEdit(tx: Prisma.TransactionClient, bugId: string, actorId: string): Promise<{ supersededJudgements: number; reopenedReview: boolean }> {
  const now = new Date();
  const superseded = await tx.testVerdict.updateMany({ where: { bugId, supersededAt: null }, data: { supersededAt: now } });
  const bug = await tx.bug.findUnique({ where: { id: bugId }, select: { substatus: true } });
  const reopenedReview = bug?.substatus === "accepted";
  if (reopenedReview) {
    await tx.bug.update({ where: { id: bugId }, data: moveTo("requires_review") });
    await tx.bugActivity.create({
      data: {
        bugId,
        actorId,
        type: "status_changed",
        summary: statusChangedSummary("accepted", "requires_review"),
        metadata: { field: "status", from: "accepted", to: "requires_review", via: "edited" },
      },
    });
  }
  return { supersededJudgements: superseded.count, reopenedReview };
}
