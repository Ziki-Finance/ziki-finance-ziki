import { notFound } from "next/navigation";
import { FeedbackDetail } from "@/components/feedback-detail";
import { listPublicFeedbackIdeas } from "@/lib/public-feedback-ideas";
import type { PublicProjectRef } from "@/lib/public-project-paths";
export async function PublicFeedbackIdeaDetail({ project, number }: { project: PublicProjectRef; number: number }) {
  if (!Number.isSafeInteger(number) || number < 1) notFound();
  const [idea] = await listPublicFeedbackIdeas(project.orgSlug, { projectSlug: project.projectSlug, number });
  if (!idea) notFound();
  return <FeedbackDetail idea={idea} />;
}
