import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Follow-up questions for a request too thin to act on (#754). Instead of leaving "my site is broken" as it is,
 * Ziki asks the reporter at most three plain, fixed questions in the request itself. Their answers (or their own
 * agent's, through the API) are saved on the request; once all are answered they go under the original words and
 * the reporter sees one sentence to confirm: "Here's what we'll fix: … Looks right?" Yes moves it on as usual;
 * Change it keeps the correction under it and moves it on too. No AI is used here (#ai).
 *
 * Quiet reporters get one friendly reminder after 24 hours; after 72 hours the request shows "Waiting on you", and
 * nothing else happens.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export const INTAKE_MAX_QUESTIONS = 3;
export const INTAKE_REMIND_AFTER_MS = 24 * 60 * 60 * 1000;
export const INTAKE_WAITING_AFTER_MS = 72 * 60 * 60 * 1000;

export const INTAKE_STATES = ["asking", "confirming", "confirmed"] as const;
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

/** The questions to ask: what's missing from the words they gave. Fixed, never AI (#ai). */
export function defaultIntakeQuestions(request: { title: string; description: string }): string[] {
  const text = `${request.title}\n${request.description}`;
  const questions: string[] = [];
  if (!/https?:\/\/\S+/i.test(text)) questions.push("Which page is it on? Paste the link.");
  questions.push("What did you expect to see, and what did you see instead?");
  questions.push("Can you add a screenshot of it?");
  return questions.slice(0, INTAKE_MAX_QUESTIONS);
}

/**
 * A short line with no sentence punctuation is almost certainly a field label from a template ("Expected",
 * "Browser / app version:"), not content: real sentences run longer or end in . ? !
 */
function isLabelOnlyLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^\d+\.?$/.test(trimmed)) return true;
  const words = trimmed.replace(/:$/, "").trim().split(/\s+/);
  return words.length <= 6 && !/[.?!]/.test(trimmed);
}

/** A request too thin to act on (an unfilled template, a few words): it gets the follow-up questions. */
export function isTooThinToAct(description: string): boolean {
  const contentLines = description
    .split("\n")
    .map((line) => line.replace(/^#{1,6}\s*/, "").replace(/^[-*]\s*/, "").trim())
    .filter((line) => line.length > 0 && !isLabelOnlyLine(line));
  return contentLines.join(" ").replace(/\s+/g, " ").trim().length < 25;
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
} satisfies Prisma.BugSelect;

type IntakeRow = Prisma.BugGetPayload<{ select: typeof intakeSelect }>;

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

/** Ask the questions on a ticket that has none yet. Returns false when it already has some. */
export async function askIntakeQuestions(db: Db, bugId: string, questions: string[], now = new Date()): Promise<boolean> {
  const plain = [...new Set(questions.map((q) => q.trim()).filter(isPlainQuestion))].slice(0, INTAKE_MAX_QUESTIONS);
  if (!plain.length) return false;
  const claimed = await db.bug.updateMany({
    where: { id: bugId, status: "feedback", intakeState: null },
    data: { intakeState: "asking", intakeAskedAt: now },
  });
  if (claimed.count === 0) return false;
  await db.intakeQuestion.createMany({ data: plain.map((question, index) => ({ bugId, position: index + 1, question })) });
  return true;
}

export class IntakeError extends Error {
  constructor(public status: 403 | 404 | 409 | 422, public code: string, message: string) {
    super(message);
  }
}

/** Who answers: the reporter themself, or an agent their account owns. */
export type IntakeActor = { userId: string; agentId: string | null };

async function reporterTicket(db: Db, bugId: string, actor: IntakeActor) {
  const ticket = await db.bug.findFirst({
    where: { id: bugId, isDeleted: false },
    select: { id: true, status: true, reporterId: true, beneficiaryUserId: true, ...intakeSelect },
  });
  if (!ticket) throw new IntakeError(404, "not_found", "That request doesn't exist or was deleted.");
  if (actor.userId !== ticket.reporterId && actor.userId !== ticket.beneficiaryUserId) {
    throw new IntakeError(403, "not_reporter", "Only the person who sent the request, or their own agent, answers its questions.");
  }
  return ticket;
}

/**
 * Save (or change) the answer to one question. With every question answered the request moves on to being
 * confirmed. A screenshot is one of the ticket's attachments.
 */
export async function answerIntakeQuestion(
  db: Db,
  bugId: string,
  actor: IntakeActor,
  input: { position: number; answer?: string | null; attachmentId?: string | null },
  now = new Date(),
): Promise<IntakeView> {
  const ticket = await reporterTicket(db, bugId, actor);
  if (ticket.intakeState !== "asking") {
    throw new IntakeError(409, "not_asking", ticket.intakeState ? "Its questions are already answered." : "This request has no questions to answer.");
  }
  const question = ticket.intakeQuestions.find((q) => q.position === input.position);
  if (!question) throw new IntakeError(404, "no_such_question", `There is no question ${input.position} on this request.`);
  const answer = input.answer?.trim() ? input.answer.trim().slice(0, 4_000) : null;
  const attachmentId = input.attachmentId?.trim() || null;
  if (!answer && !attachmentId) throw new IntakeError(422, "empty_answer", "Write an answer or add a screenshot.");
  if (attachmentId) {
    const file = await db.attachment.findFirst({ where: { id: attachmentId, bugId }, select: { id: true } });
    if (!file) throw new IntakeError(422, "invalid_attachment", "That screenshot isn't one of this request's files.");
  }
  await db.intakeQuestion.update({
    where: { id: question.id },
    data: { answer, attachmentId, answeredAt: now, answeredByAgentId: actor.agentId },
  });
  const open = ticket.intakeQuestions.filter((q) => q.id !== question.id && q.answeredAt === null).length;
  if (open === 0) {
    // All answered: the answers go under what they wrote, as they gave them, and the reporter confirms. No AI rewrites it.
    const answered = ticket.intakeQuestions.map((q) => (q.id === question.id ? { ...q, answer, attachmentId } : q));
    const current = await db.bug.findUniqueOrThrow({ where: { id: bugId }, select: { title: true, description: true } });
    await db.bug.update({
      where: { id: bugId },
      data: {
        intakeState: "confirming",
        intakeSummary: intakeConfirmSentence(current.title),
        description: `${current.description.trim()}\n\n## Follow-up answers from the reporter\n${intakeAnswersText(answered)}\n`,
      },
    });
  }
  return readIntake(db, bugId, now) as Promise<IntakeView>;
}

export async function readIntake(db: Db, bugId: string, now = new Date()): Promise<IntakeView | null> {
  const row = await db.bug.findUnique({ where: { id: bugId }, select: intakeSelect });
  return row ? intakeView(row, now) : null;
}

function intakeAnswersText(questions: { question: string; answer: string | null; attachmentId: string | null }[]): string {
  return questions
    .map((q) => `Q: ${q.question}\nA: ${q.answer ?? ""}${q.attachmentId ? " (a screenshot is attached)" : ""}`.trim())
    .join("\n\n");
}

/** "Here's what we'll fix: …": the request's title as one plain sentence. */
export function intakeConfirmSentence(summary: string): string {
  const text = summary.trim().replace(/\s+/g, " ").replace(/[.!?]*$/, "");
  return `Here's what we'll fix: ${text}.`;
}

/**
 * The reporter's answer to "Looks right?": Yes confirms it and it moves on as usual; Change it takes what's wrong,
 * keeps it with the answers, and it is written again.
 */
export async function confirmIntake(
  db: Db,
  bugId: string,
  actor: IntakeActor,
  input: { ok: true } | { ok: false; change: string },
): Promise<IntakeView> {
  const ticket = await reporterTicket(db, bugId, actor);
  if (ticket.intakeState !== "confirming") {
    throw new IntakeError(409, "not_confirming", ticket.intakeState === "confirmed" ? "It is already confirmed." : "There is nothing to confirm yet.");
  }
  if (input.ok) {
    await db.bug.update({ where: { id: bugId }, data: { intakeState: "confirmed" } });
  } else {
    const change = input.change.trim();
    if (!change) throw new IntakeError(422, "empty_change", "Say what should change.");
    const current = await db.bug.findUniqueOrThrow({ where: { id: bugId }, select: { description: true } });
    await db.bug.update({
      where: { id: bugId },
      data: { intakeState: "confirmed", intakeSummary: null, description: `${current.description.trim()}\n\n## What the reporter changed\n${change.slice(0, 2_000)}\n` },
    });
  }
  return (await readIntake(db, bugId)) as IntakeView;
}

/** Requests whose reporter hasn't answered for 24 hours and has had no reminder yet. */
export function remindDueWhere(now = new Date()): Prisma.BugWhereInput {
  return {
    isDeleted: false,
    status: "feedback",
    intakeState: "asking",
    intakeRemindedAt: null,
    intakeAskedAt: { lte: new Date(now.getTime() - INTAKE_REMIND_AFTER_MS) },
  };
}
