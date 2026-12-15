import "server-only";
import { prisma } from "@/lib/prisma";
import { workAlertView } from "@/lib/agents/work-alerts";

export type GetStartedItem = { key: string; action: string; number: number; title: string; url: string };

export type GetStartedAlert = {
  id: string;
  projectName: string;
  headline: string;
  question: string;
  items: GetStartedItem[];
  answer: "yes" | "no" | "later" | null;
};

export type GetStartedState = {
  agentId: string;
  agentName: string;
  alert: GetStartedAlert | null;
};

/**
 * The work Ziki has picked out for the agent
 * (its open work alert in the organisation the owner is in). Null while the
 * agent is inactive.
 */
export async function loadGetStarted(
  agent: { id: string; name: string },
  organisationId: string,
): Promise<GetStartedState | null> {
  const [row, alertRow] = await Promise.all([
    prisma.agent.findUnique({
      where: { id: agent.id },
      select: { inactiveAt: true },
    }),
    prisma.workAlert.findFirst({
      where: { agentId: agent.id, organisationId, status: "sent", endedAt: null },
      orderBy: { createdAt: "desc" },
      include: { project: { select: { id: true, name: true } } },
    }),
  ]);
  if (!row || row.inactiveAt) return null;

  let alert: GetStartedAlert | null = null;
  if (alertRow) {
    const view = workAlertView(alertRow, alertRow.project);
    alert = {
      id: view.id,
      projectName: view.project.name,
      headline: view.headline,
      question: view.question,
      items: view.share.map((item) => ({ key: item.key, action: item.action, number: item.number, title: item.title, url: item.url })),
      answer: view.answer,
    };
  }

  return {
    agentId: agent.id,
    agentName: agent.name,
    alert,
  };
}
