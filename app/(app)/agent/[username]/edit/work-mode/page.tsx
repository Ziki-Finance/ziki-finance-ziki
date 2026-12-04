import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { WORK_ROW_SELECT } from "@/lib/agents/work-mode";
import { loadEditContext } from "../context";
import { EditSection } from "../section";
import { WorkLimitsForm } from "./work-limits-form";

export const metadata = { title: "Work limits" };

/** The most the agent may take on: its task and spending caps (#agent-work-mode). Its owner only. */
export default async function EditWorkLimitsPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const { thread, isOwner, revoked } = await loadEditContext(username);
  if (!isOwner) notFound();
  const row = await prisma.agent.findUnique({ where: { id: thread.agent.id }, select: WORK_ROW_SELECT });
  if (!row) notFound();
  return (
    <EditSection title="Work limits" description="The most it may take on at once, in a day, and in model spend.">
      {revoked ? null : <WorkLimitsForm agentId={thread.agent.id} initial={row} />}
    </EditSection>
  );
}
