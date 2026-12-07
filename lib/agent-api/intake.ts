import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { audit } from "@/lib/agents/audit";
import { parseIssueRef } from "@/lib/issue-ref";
import { answerIntakeQuestion, confirmIntake, IntakeError, readIntake, type IntakeView } from "@/lib/intake";

/**
 * The agent API's follow-up questions (#754): `GET /api/v1/ideas/{id}/intake` reads them, `POST …/intake/answers`
 * answers one, `POST …/intake/confirm` says Yes or what to change. A reporter's own agent answers for its owner;
 * any other agent may read them, but answering or confirming is refused with 403 `not_reporter`.
 */

export const intakeAnswerSchema = z
  .object({
    position: z.number().int().min(1).max(3),
    answer: z.string().trim().max(4_000).optional(),
    attachmentId: z.string().trim().min(1).max(191).optional(),
    projectId: z.string().trim().min(1).max(191).optional(),
  })
  .strict()
  .refine((body) => Boolean(body.answer || body.attachmentId), { message: "Give an answer or a screenshot's attachmentId.", path: ["answer"] });

export const intakeConfirmSchema = z
  .object({
    ok: z.boolean(),
    change: z.string().trim().max(2_000).optional(),
    projectId: z.string().trim().min(1).max(191).optional(),
  })
  .strict()
  .refine((body) => body.ok || Boolean(body.change), { message: "Say what should change.", path: ["change"] });

type Scope = { organisationId: string; projectId: string };

async function ideaIn(scope: Scope, ref: string) {
  const parsed = parseIssueRef(ref);
  const idea = await prisma.idea.findFirst({
    where: { organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false, ...(parsed.kind === "number" ? { number: parsed.number } : { id: ref }) },
    select: { id: true, number: true },
  });
  if (!idea) throw new IssueApiError(404, "Idea not found in this project.", { error: "not_found", message: "Idea not found in this project." });
  return idea;
}

function asApiError(error: unknown): never {
  if (error instanceof IntakeError) throw new IssueApiError(error.status, error.message, { error: error.code, message: error.message });
  throw error;
}

const shaped = (idea: { id: string; number: number }, intake: IntakeView | null) => ({ ideaId: idea.id, number: idea.number, intake });

export async function readAgentIntake(scope: Scope, ref: string) {
  const idea = await ideaIn(scope, ref);
  return shaped(idea, await readIntake(prisma, idea.id));
}

export async function agentAnswerIntake(agent: AgentContext, scope: Scope, ref: string, input: z.infer<typeof intakeAnswerSchema>) {
  const idea = await ideaIn(scope, ref);
  const intake = await prisma
    .$transaction((tx) => answerIntakeQuestion(tx, idea.id, { userId: agent.ownerId, agentId: agent.agentId }, input))
    .catch(asApiError);
  await audit(agent, "idea.intake_answered", `idea:${idea.id}`, { position: input.position });
  return shaped(idea, intake);
}

export async function agentConfirmIntake(agent: AgentContext, scope: Scope, ref: string, input: z.infer<typeof intakeConfirmSchema>) {
  const idea = await ideaIn(scope, ref);
  const intake = await prisma
    .$transaction((tx) => confirmIntake(tx, idea.id, { userId: agent.ownerId, agentId: agent.agentId }, input.ok ? { ok: true } : { ok: false, change: input.change ?? "" }))
    .catch(asApiError);
  await audit(agent, input.ok ? "idea.intake_confirmed" : "idea.intake_changed", `idea:${idea.id}`, input.ok ? {} : { change: input.change });
  return shaped(idea, intake);
}
