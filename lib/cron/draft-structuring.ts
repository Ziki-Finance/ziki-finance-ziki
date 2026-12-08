import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isUnstructuredDraft, formatStructuredDescription } from "@/lib/ideas";
import {
  isTooThinToStructure,
  buildExtractionPrompt,
  parseExtraction,
  type Extraction,
} from "../../scripts/agents/structure-drafts";
import { audit } from "@/lib/agents/audit";
import { logger } from "@/lib/logger";
import { activeIn } from "@/lib/agents/active-in";
import {
  askIntakeQuestions,
  buildIntakeQuestionsPrompt,
  defaultIntakeQuestions,
  intakeSelect,
  intakeSourceText,
  parseIntakeQuestions,
  remindDueWhere,
  writeIntakeIssue,
} from "@/lib/intake";
import { sendMail } from "@/lib/mail";
import { absoluteUrl } from "@/lib/site-url";
import { ticketPath, refOf } from "@/lib/project-paths";

/**
 * Draft Idea Auto-Structuring Sweep (follow-up to #682 / #685).
 *
 * Rides the same in-process cron everything else in lib/cron/ rides
 * (instrumentation.ts -> startPlatformCron() -> runPlatformSweeps(), once a
 * minute inside the running server) rather than a separate GitHub Actions
 * workflow or Vercel cron. Needs only ANTHROPIC_API_KEY as an env var on
 * whatever actually runs the app (Coolify) -- no agent API key, since this
 * writes to the database directly, like the other platform sweeps. A real
 * agent row ("Structuring Bot") is still looked up per organisation, but only for
 * its id, to attribute the audit log entry -- not for a credential.
 *
 * Bounded: processes at most `limit` ideas per run, so one run can't run
 * away (#685 review feedback). Idempotent: re-checks isUnstructuredDraft()
 * on each idea immediately before writing, so a draft structured by
 * another run (or a human) in the meantime is skipped, never
 * double-written.
 */
export type DraftStructuringResult = {
  structured: number;
  /** Thin drafts that got follow-up questions (#754). */
  asked: number;
  /** Answered requests written up and waiting on the reporter's Yes. */
  written: number;
  reminded: number;
  flagged: number;
  skipped: number;
  failed: number;
  errors: Array<{ ideaId: string; error: string }>;
};

async function askModel(anthropicApiKey: string, anthropicModel: string, prompt: string): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": anthropicApiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({ model: anthropicModel, max_tokens: 1024, messages: [{ role: "user", content: prompt }] }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Anthropic API -> ${response.status}: ${body.slice(0, 500)}`);
  }
  const data = await response.json();
  return data.content?.[0]?.text ?? "";
}

/**
 * #754: thin drafts get at most three plain follow-up questions; answered ones are written up for the reporter to
 * confirm; quiet reporters get one reminder after 24 hours. Questions come from the model when it is configured, and
 * from the plain defaults otherwise, so a thin request is never left as it is.
 */
async function sweepIntake(result: DraftStructuringResult, limit: number, model: { key?: string; name: string }) {
  const thin = await prisma.bug.findMany({
    where: { status: "feedback", isDeleted: false, createdByAgentId: null, intakeState: null, securityFinding: { is: null } },
    select: { id: true, title: true, description: true, createdByAgentId: true },
    orderBy: { createdAt: "asc" },
    take: limit * 2,
  });
  for (const idea of thin.filter((row) => isUnstructuredDraft(row) && isTooThinToStructure(row.description)).slice(0, limit)) {
    try {
      let questions = defaultIntakeQuestions(idea);
      if (model.key) {
        try {
          questions = parseIntakeQuestions(await askModel(model.key, model.name, buildIntakeQuestionsPrompt(idea)), idea);
        } catch (error) {
          logger.error(`[cron] intake: the model couldn't pick questions for idea ${idea.id}; asking the plain ones.`, error);
        }
      }
      if (await askIntakeQuestions(prisma, idea.id, questions)) result.asked++;
    } catch (error) {
      result.failed++;
      result.errors.push({ ideaId: idea.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  if (model.key) {
    const answered = await prisma.bug.findMany({
      where: { status: "feedback", isDeleted: false, intakeState: "answered" },
      select: { id: true, title: true, description: true, ...intakeSelect },
      take: limit,
    });
    for (const idea of answered) {
      try {
        const source = intakeSourceText(idea.description, idea.intakeQuestions);
        const fields = parseExtraction(await askModel(model.key, model.name, buildExtractionPrompt({ title: idea.title, description: source })));
        if (await writeIntakeIssue(prisma, idea.id, fields)) result.written++;
      } catch (error) {
        result.failed++;
        result.errors.push({ ideaId: idea.id, error: error instanceof Error ? error.message : String(error) });
      }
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
}

async function extractFields(
  anthropicApiKey: string,
  anthropicModel: string,
  issue: { title: string; description: string },
): Promise<Extraction> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": anthropicApiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: anthropicModel,
      max_tokens: 1024,
      messages: [{ role: "user", content: buildExtractionPrompt(issue) }],
    }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Anthropic API -> ${response.status}: ${body.slice(0, 500)}`);
  }
  const data = await response.json();
  const text: string = data.content?.[0]?.text ?? "";
  return parseExtraction(text);
}

export async function sweepUndraftedIdeas(options?: {
  limit?: number;
  anthropicApiKey?: string;
  anthropicModel?: string;
}): Promise<DraftStructuringResult> {
  const limit = options?.limit ?? 20;
  const anthropicApiKey = options?.anthropicApiKey ?? process.env.ANTHROPIC_API_KEY;
  const anthropicModel = options?.anthropicModel ?? process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5";

  const result: DraftStructuringResult = { structured: 0, asked: 0, written: 0, reminded: 0, flagged: 0, skipped: 0, failed: 0, errors: [] };

  await sweepIntake(result, limit, { key: anthropicApiKey, name: anthropicModel });

  if (!anthropicApiKey) {
    logger.error("[cron] sweepUndraftedIdeas: ANTHROPIC_API_KEY is not configured, skipping run.");
    return result;
  }

  // Candidate pool: open, human-filed ideas. isUnstructuredDraft() narrows
  // further below (it needs the description text, not just a DB filter).
  const candidates = await prisma.bug.findMany({
    // #security-findings: a private finding's idea is a placeholder; it is never rewritten.
    // #754: a request with follow-up questions is written up from its answers instead.
    where: { status: "feedback", isDeleted: false, createdByAgentId: null, intakeState: null, securityFinding: { is: null } },
    select: { id: true, number: true, title: true, description: true, status: true, createdByAgentId: true, organisationId: true },
    orderBy: { createdAt: "asc" },
    take: limit * 2, // isUnstructuredDraft() will drop some; over-fetch a bit
  });

  const drafts = candidates.filter(isUnstructuredDraft).slice(0, limit);
  if (drafts.length === 0) return result;

  // The agent every structured idea gets attributed to. Resolved once per
  // run, scoped per-organisation below (an idea's organisation may differ).
  const agentCache = new Map<string, { id: string; organisationId: string } | null>();
  async function structuringAgentFor(organisationId: string) {
    if (agentCache.has(organisationId)) return agentCache.get(organisationId) ?? null;
    const agent = await prisma.agent.findFirst({
      where: { ...activeIn(organisationId), name: "Structuring Bot", revokedAt: null },
      select: { id: true },
    });
    const found = agent ? { id: agent.id, organisationId } : null;
    agentCache.set(organisationId, found);
    return found;
  }

  for (const idea of drafts) {
    try {
      if (isTooThinToStructure(idea.description)) {
        result.flagged++;
        continue;
      }

      const agent = await structuringAgentFor(idea.organisationId);
      if (!agent) {
        logger.error(`[cron] sweepUndraftedIdeas: no "Structuring Bot" agent found for organisation ${idea.organisationId}, skipping idea ${idea.id}.`);
        result.failed++;
        result.errors.push({ ideaId: idea.id, error: "No Structuring Bot agent configured for this organisation." });
        continue;
      }

      const fields = await extractFields(anthropicApiKey, anthropicModel, idea);

      // Re-check right before writing: another run or a human may have
      // structured/edited this idea since it was listed above.
      const fresh = await prisma.bug.findUnique({
        where: { id: idea.id },
        select: { id: true, title: true, description: true, status: true, createdByAgentId: true },
      });
      if (!fresh || fresh.status !== "feedback" || !isUnstructuredDraft(fresh)) {
        result.skipped++;
        continue;
      }

      const nextDescription = formatStructuredDescription(fresh.description, fields);

      await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await tx.bug.update({
          where: { id: idea.id },
          data: { description: nextDescription },
        });
        await audit(
          { agentId: agent.id, organisationId: agent.organisationId },
          "issue.structured",
          `bug:${idea.id}`,
          { beforeTitle: fresh.title, afterTitle: fresh.title, beforeDescription: fresh.description },
          { db: tx, bugId: idea.id },
        );
      });

      result.structured++;
    } catch (error) {
      logger.error(`[cron] sweepUndraftedIdeas: failed on idea ${idea.id}:`, error);
      result.failed++;
      result.errors.push({ ideaId: idea.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return result;
}
