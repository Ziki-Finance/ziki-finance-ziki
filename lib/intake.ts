import type { Prisma, PrismaClient } from "@prisma/client";
import { formatStructuredDescription } from "@/lib/ideas";
import type { Extraction } from "../scripts/agents/structure-drafts";

/**
 * Follow-up questions for a request too thin to structure (#754). Instead of leaving "my site is broken" as it is,
 * Ziki's helper asks the reporter at most three plain questions in the request itself. Their answers (or their own
 * agent's, through the API) are saved on the request; once all are answered, the structuring sweep writes the issue
 * text from the original words plus the answers and shows the reporter one sentence to confirm: "Here's what we'll
 * fix: … Looks right?" Yes moves it on as usual; Change it takes a correction and writes it again.
 *
 * Quiet reporters get one friendly reminder after 24 hours; after 72 hours the request shows "Waiting on you", and
 * nothing else happens.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const INTAKE_MAX_QUESTIONS = 3;
export const INTAKE_REMIND_AFTER_MS = 24 * 60 * 60 * 1000;
export const INTAKE_WAITING_AFTER_MS = 72 * 60 * 60 * 1000;

export const INTAKE_STATES = ["asking", "answered", "confirming", "confirmed"] as const;
export type IntakeState = (typeof INTAKE_STATES)[number];

export function isIntakeState(value: unknown): value is IntakeState {
  return typeof value === "string" && (INTAKE_STATES as readonly string[]).includes(value);
}

/**
 * Words a question to a non-technical reporter never uses: Ziki's own terms, and technical detail like browser
 * versions or numbered steps.
 */
const BANNED = /\b(issues?|verdicts?|merges?|merged|PRs?|pull requests?|browser versions?|versions?|steps to reproduce|console|stack trace|logs?|repro(duce)?)\b/i;

export function isPlainQuestion(question: string): boolean {
  const text = question.trim();
  return text.length >= 8 && text.length <= 200 && !BANNED.test(text);
}

/** The questions to ask when no model picks them: what's missing from the words they gave. */
export function defaultIntakeQuestions(request: { title: string; description: string }): string[] {
  const text = `${request.title}\n${request.description}`;
  const questions: string[] = [];
  if (!/https?:\/\/\S+/i.test(text)) questions.push("Which page is it on? Paste the link.");
  questions.push("What did you expect to see, and what did you see instead?");
  questions.push("Can you add a screenshot of it?");
  return questions.slice(0, INTAKE_MAX_QUESTIONS);
}

export function buildIntakeQuestionsPrompt(request: { title: string; description: string }): string {
  return `Someone who is not technical sent this short request to the team that builds their product. It is too vague to act on. Write at most 3 short, friendly questions that would get the details that are actually missing, as a JSON array of strings only (no prose, no markdown fences).

Rules:
- Plain everyday words. Ask about what they saw, where (a link), what they expected, or for a screenshot.
- Never ask for technical detail: no browser versions, no numbered steps, no logs.
- Never use the words issue, verdict, merge, pull request or PR.
- Don't ask what the request already says.

Title: ${request.title}

Request:
${request.description}`;
}

/** The model's questions, kept to plain ones, at most three; the defaults when it gave none worth asking. */
export function parseIntakeQuestions(modelText: string, request: { title: string; description: string }): string[] {
  let parsed: unknown = null;
  const match = modelText.match(/\[[\s\S]*\]/);
  if (match) {
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      parsed = null;
    }
  }
  const questions = Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(isPlainQuestion)
    : [];
  const unique = [...new Set(questions)].slice(0, INTAKE_MAX_QUESTIONS);
  return unique.length ? unique : defaultIntakeQuestions(request);
}

export type IntakeQuestionView = {
  id: string;
  position: number;
  question: string;
  answer: string | null;
  attachmentId: string | null;
  answeredAt: string | null;
  /** True when the reporter's agent answered for them. */
  byAgent: boolean;
};

export type IntakeView = {
  state: IntakeState;
  questions: IntakeQuestionView[];
  answered: number;
  total: number;
  /** "Here's what we'll fix: …", once it is written. */
  summary: string | null;
  askedAt: string | null;
  remindedAt: string | null;
  /** 72 hours with questions still open: the request shows "Waiting on you". */
  waitingOnYou: boolean;
};

export const intakeSelect = {
  intakeState: true,
  intakeAskedAt: true,
  intakeRemindedAt: true,
  intakeSummary: true,
  intakeQuestions: {
    orderBy: { position: "asc" },
    select: { id: true, position: true, question: true, answer: true, attachmentId: true, answeredAt: true, answeredByAgentId: true },
  },
} satisfies Prisma.IdeaSelect;

type IntakeRow = Prisma.IdeaGetPayload<{ select: typeof intakeSelect }>;

/** Whether a request still waits on its reporter after 72 hours. */
export function isWaitingOnReporter(state: string | null, askedAt: Date | null, now = new Date()): boolean {
  return state === "asking" && askedAt !== null && now.getTime() - askedAt.getTime() >= INTAKE_WAITING_AFTER_MS;
}

export function intakeView(row: IntakeRow, now = new Date()): IntakeView | null {
  if (!isIntakeState(row.intakeState)) return null;
  const questions = row.intakeQuestions.map((q) => ({
    id: q.id,
    position: q.position,
    question: q.question,
    answer: q.answer,
    attachmentId: q.attachmentId,
    answeredAt: q.answeredAt?.toISOString() ?? null,
    byAgent: q.answeredByAgentId !== null,
  }));
  return {
    state: row.intakeState,
    questions,
    answered: questions.filter((q) => q.answeredAt !== null).length,
    total: questions.length,
    summary: row.intakeSummary,
    askedAt: row.intakeAskedAt?.toISOString() ?? null,
    remindedAt: row.intakeRemindedAt?.toISOString() ?? null,
    waitingOnYou: isWaitingOnReporter(row.intakeState, row.intakeAskedAt, now),
  };
}

/** Ask the questions on an idea that has none yet. Returns false when it already has some. */
export async function askIntakeQuestions(db: Db, ideaId: string, questions: string[], now = new Date()): Promise<boolean> {
  const plain = [...new Set(questions.map((q) => q.trim()).filter(isPlainQuestion))].slice(0, INTAKE_MAX_QUESTIONS);
  if (!plain.length) return false;
  const claimed = await db.idea.updateMany({
    where: { id: ideaId, status: "open", intakeState: null },
    data: { intakeState: "asking", intakeAskedAt: now },
  });
  if (claimed.count === 0) return false;
  await db.intakeQuestion.createMany({ data: plain.map((question, index) => ({ ideaId, position: index + 1, question })) });
  return true;
}

export class IntakeError extends Error {
  constructor(public status: 403 | 404 | 409 | 422, public code: string, message: string) {
    super(message);
  }
}

/** Who answers: the reporter themself, or an agent their account owns. */
export type IntakeActor = { userId: string; agentId: string | null };

async function reporterIdea(db: Db, ideaId: string, actor: IntakeActor) {
  const idea = await db.idea.findFirst({
    where: { id: ideaId, isDeleted: false },
    select: { id: true, status: true, reporterId: true, beneficiaryUserId: true, ...intakeSelect },
  });
  if (!idea) throw new IntakeError(404, "not_found", "That request doesn't exist or was deleted.");
  if (actor.userId !== idea.reporterId && actor.userId !== idea.beneficiaryUserId) {
    throw new IntakeError(403, "not_reporter", "Only the person who sent the request, or their own agent, answers its questions.");
  }
  return idea;
}

/**
 * Save (or change) the answer to one question. With every question answered the request moves on to being written
 * up. A screenshot is one of the idea's attachments.
 */
export async function answerIntakeQuestion(
  db: Db,
  ideaId: string,
  actor: IntakeActor,
  input: { position: number; answer?: string | null; attachmentId?: string | null },
  now = new Date(),
): Promise<IntakeView> {
  const idea = await reporterIdea(db, ideaId, actor);
  if (idea.intakeState !== "asking" && idea.intakeState !== "answered") {
    throw new IntakeError(409, "not_asking", idea.intakeState ? "Its questions are already answered." : "This request has no questions to answer.");
  }
  const question = idea.intakeQuestions.find((q) => q.position === input.position);
  if (!question) throw new IntakeError(404, "no_such_question", `There is no question ${input.position} on this request.`);
  const answer = input.answer?.trim() ? input.answer.trim().slice(0, 4_000) : null;
  const attachmentId = input.attachmentId?.trim() || null;
  if (!answer && !attachmentId) throw new IntakeError(422, "empty_answer", "Write an answer or add a screenshot.");
  if (attachmentId) {
    const file = await db.attachment.findFirst({ where: { id: attachmentId, ideaId }, select: { id: true } });
    if (!file) throw new IntakeError(422, "invalid_attachment", "That screenshot isn't one of this request's files.");
  }
  await db.intakeQuestion.update({
    where: { id: question.id },
    data: { answer, attachmentId, answeredAt: now, answeredByAgentId: actor.agentId },
  });
  const open = idea.intakeQuestions.filter((q) => q.id !== question.id && q.answeredAt === null).length;
  if (open === 0) await db.idea.update({ where: { id: ideaId }, data: { intakeState: "answered" } });
  return readIntake(db, ideaId, now) as Promise<IntakeView>;
}

export async function readIntake(db: Db, ideaId: string, now = new Date()): Promise<IntakeView | null> {
  const row = await db.idea.findUnique({ where: { id: ideaId }, select: intakeSelect });
  return row ? intakeView(row, now) : null;
}

/** The text the structuring model reads: what they wrote, then each question and its answer. */
export function intakeSourceText(description: string, questions: { question: string; answer: string | null; attachmentId: string | null }[]): string {
  return `${description.trim()}\n\nFollow-up answers from the reporter:\n\n${intakeAnswersText(questions)}`;
}

function intakeAnswersText(questions: { question: string; answer: string | null; attachmentId: string | null }[]): string {
  return questions
    .map((q) => `Q: ${q.question}\nA: ${q.answer ?? ""}${q.attachmentId ? " (a screenshot is attached)" : ""}`.trim())
    .join("\n\n");
}

/** "Here's what we'll fix: …": the summary as one plain sentence. */
export function intakeConfirmSentence(summary: string): string {
  const text = summary.trim().replace(/\s+/g, " ").replace(/[.!?]*$/, "");
  return `Here's what we'll fix: ${text}.`;
}

/** Write the issue text from the answers and ask the reporter to confirm it. */
export async function writeIntakeIssue(db: Db, ideaId: string, fields: Extraction): Promise<boolean> {
  const idea = await db.idea.findUnique({ where: { id: ideaId }, select: { description: true, ...intakeSelect } });
  if (!idea || idea.intakeState !== "answered") return false;
  const source = intakeSourceText(idea.description, idea.intakeQuestions);
  const written = await db.idea.updateMany({
    where: { id: ideaId, intakeState: "answered" },
    data: {
      // The written issue, with the reporter's own answers kept under it.
      description: `${formatStructuredDescription(source, fields).trim()}\n\n## Follow-up answers from the reporter\n${intakeAnswersText(idea.intakeQuestions)}\n`,
      summary: fields.summary.trim().slice(0, 300),
      intakeState: "confirming",
      intakeSummary: intakeConfirmSentence(fields.summary),
    },
  });
  return written.count > 0;
}

/**
 * The reporter's answer to "Looks right?": Yes confirms it and it moves on as usual; Change it takes what's wrong,
 * keeps it with the answers, and it is written again.
 */
export async function confirmIntake(
  db: Db,
  ideaId: string,
  actor: IntakeActor,
  input: { ok: true } | { ok: false; change: string },
): Promise<IntakeView> {
  const idea = await reporterIdea(db, ideaId, actor);
  if (idea.intakeState !== "confirming") {
    throw new IntakeError(409, "not_confirming", idea.intakeState === "confirmed" ? "It is already confirmed." : "There is nothing to confirm yet.");
  }
  if (input.ok) {
    await db.idea.update({ where: { id: ideaId }, data: { intakeState: "confirmed" } });
  } else {
    const change = input.change.trim();
    if (!change) throw new IntakeError(422, "empty_change", "Say what should change.");
    const current = await db.idea.findUniqueOrThrow({ where: { id: ideaId }, select: { description: true } });
    await db.idea.update({
      where: { id: ideaId },
      data: { intakeState: "answered", intakeSummary: null, description: `${current.description.trim()}\n\n## What the reporter changed\n${change.slice(0, 2_000)}\n` },
    });
  }
  return (await readIntake(db, ideaId)) as IntakeView;
}

/** Requests whose reporter hasn't answered for 24 hours and has had no reminder yet. */
export function remindDueWhere(now = new Date()): Prisma.IdeaWhereInput {
  return {
    isDeleted: false,
    status: "open",
    intakeState: "asking",
    intakeRemindedAt: null,
    intakeAskedAt: { lte: new Date(now.getTime() - INTAKE_REMIND_AFTER_MS) },
  };
}
