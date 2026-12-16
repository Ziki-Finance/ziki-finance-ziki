import { prisma } from "@/lib/prisma";
import { isUnstructuredDraft } from "@/lib/ideas";
import { logger } from "@/lib/logger";
import { askIntakeQuestions, defaultIntakeQuestions, isTooThinToAct, remindDueWhere } from "@/lib/intake";
import { sendMail } from "@/lib/mail";
import { absoluteUrl } from "@/lib/site-url";
import { ticketPath, refOf } from "@/lib/project-paths";

/**
 * The follow-up questions sweep (#754), run by the platform cron every minute. A request too thin to act on gets
 * the plain, fixed follow-up questions; a reporter quiet for 24 hours gets one reminder. It never calls AI (#ai):
 * nothing scheduled does. Bounded to `limit` requests a run.
 */
export type IntakeSweepResult = {
  /** Thin requests that got follow-up questions. */
  asked: number;
  reminded: number;
  failed: number;
  errors: Array<{ ideaId: string; error: string }>;
};

export async function sweepIntake(options?: { limit?: number }): Promise<IntakeSweepResult> {
  const limit = options?.limit ?? 20;
  const result: IntakeSweepResult = { asked: 0, reminded: 0, failed: 0, errors: [] };

  const thin = await prisma.bug.findMany({
    // #security-findings: a private finding's idea is a placeholder; it is never asked about.
    where: { status: "feedback", isDeleted: false, createdByAgentId: null, intakeState: null, securityFinding: { is: null } },
    select: { id: true, title: true, description: true, createdByAgentId: true },
    orderBy: { createdAt: "asc" },
    take: limit * 2,
  });
  for (const idea of thin.filter((row) => isUnstructuredDraft(row) && isTooThinToAct(row.description)).slice(0, limit)) {
    try {
      if (await askIntakeQuestions(prisma, idea.id, defaultIntakeQuestions(idea))) result.asked++;
    } catch (error) {
      result.failed++;
      result.errors.push({ ideaId: idea.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  const quiet = await prisma.bug.findMany({
    where: remindDueWhere(),
    select: { id: true, number: true, title: true, project: { select: { slug: true, organisation: { select: { slug: true } } } }, reporter: { select: { email: true, name: true } } },
    take: limit,
  });
  for (const idea of quiet) {
    // One reminder, whether or not it can be mailed: it is never sent twice.
    const claimed = await prisma.bug.updateMany({ where: { id: idea.id, intakeRemindedAt: null }, data: { intakeRemindedAt: new Date() } });
    if (claimed.count === 0) continue;
    result.reminded++;
    if (!idea.reporter.email) continue;
    try {
      await sendMail({
        to: idea.reporter.email,
        subject: `A quick question about "${idea.title}"`,
        text: `Hi${idea.reporter.name ? ` ${idea.reporter.name}` : ""},

We have a few short questions about your request "${idea.title}" so we can fix the right thing. It only takes a minute:

${absoluteUrl(ticketPath(refOf(idea.project), idea.number))}

Thanks!`,
      });
    } catch (error) {
      logger.error(`[cron] intake: the reminder for idea ${idea.id} couldn't be mailed.`, error);
    }
  }
  return result;
}
