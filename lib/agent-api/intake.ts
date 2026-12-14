import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { audit } from "@/lib/agents/audit";
import { FILE_TRANSACTION, storeCallFiles, type CallFile } from "@/lib/call-files";
import { issueIdFor } from "@/lib/issue-ref";
import { answerIntakeQuestion, confirmIntake, IntakeError, readIntake, type IntakeView } from "@/lib/intake";

/**
 * The agent API's follow-up questions (#754): `GET /api/v1/issues/{id}/intake` reads them, `POST …/intake/answers`
 * answers one, `POST …/intake/confirm` says Yes or what to change. A reporter's own agent answers for its owner;
 * any other agent may read them, but answering or confirming is refused with 403 `not_reporter`.
 */

export const intakeAnswerSchema = z
  .object({
    position: z.number().int().min(1).max(3),
    answer: z.string().trim().max(4_000).optional(),
    projectId: z.string().trim().min(1).max(191).optional(),
  })
  .strict();

export const intakeConfirmSchema = z
  .object({
    ok: z.boolean(),
    change: z.string().trim().max(2_000).optional(),
    projectId: z.string().trim().min(1).max(191).optional(),
  })
  .strict()
  .refine((body) => body.ok || Boolean(body.change), { message: "Say what should change.", path: ["change"] });

type Scope = { organisationId: string; projectId: string };

async function ticketIn(scope: Scope, ref: string) {
  const id = await issueIdFor(prisma, ref, scope.organisationId);
  const ticket = id
    ? await prisma.bug.findFirst({ where: { id, organisationId: scope.organisationId, projectId: scope.projectId, isDeleted: false }, select: { id: true, number: true } })
    : null;
  if (!ticket) throw new IssueApiError(404, "Ticket not found in this project.", { error: "not_found", message: "Ticket not found in this project." });
  return ticket;
}

function asApiError(error: unknown): never {
  if (error instanceof IntakeError) throw new IssueApiError(error.status, error.message, { error: error.code, message: error.message });
  throw error;
}

const shaped = (ticket: { id: string; number: number }, intake: IntakeView | null) => ({ issueId: ticket.id, number: ticket.number, intake });

export async function readAgentIntake(scope: Scope, ref: string) {
  const ticket = await ticketIn(scope, ref);
  return shaped(ticket, await readIntake(prisma, ticket.id));
}

export async function agentAnswerIntake(agent: AgentContext, scope: Scope, ref: string, input: z.infer<typeof intakeAnswerSchema>, files: readonly CallFile[]) {
  const ticket = await ticketIn(scope, ref);
  const intake = await prisma
    .$transaction(async (tx) => {
      const [screenshot] = await storeCallFiles(tx, files, { uploaderId: agent.ownerId, organisationId: scope.organisationId, bugId: ticket.id });
      return answerIntakeQuestion(tx, ticket.id, { userId: agent.ownerId, agentId: agent.agentId }, { ...input, attachmentId: screenshot });
    }, FILE_TRANSACTION)
    .catch(asApiError);
  await audit(agent, "issue.intake_answered", `issue:${ticket.id}`, { position: input.position });
  return shaped(ticket, intake);
}

export async function agentConfirmIntake(agent: AgentContext, scope: Scope, ref: string, input: z.infer<typeof intakeConfirmSchema>) {
  const ticket = await ticketIn(scope, ref);
  const intake = await prisma
    .$transaction((tx) => confirmIntake(tx, ticket.id, { userId: agent.ownerId, agentId: agent.agentId }, input.ok ? { ok: true } : { ok: false, change: input.change ?? "" }))
    .catch(asApiError);
  await audit(agent, input.ok ? "issue.intake_confirmed" : "issue.intake_changed", `issue:${ticket.id}`, input.ok ? {} : { change: input.change });
  return shaped(ticket, intake);
}
