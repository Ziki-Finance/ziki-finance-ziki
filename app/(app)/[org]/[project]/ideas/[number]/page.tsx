import { notFound, redirect } from "next/navigation";
import { issueNumberPath } from "@/lib/numbered-path";
import { requireProject } from "@/lib/project-route";
import { parseIssueRef } from "@/lib/issue-ref";

/**
 * `/<slug>/ideas/<number>` (#one-ticket): ideas are tickets now. An old link opens the ticket it became, through
 * its own number or the alias its old idea number left (`IssueNumberAlias`).
 */
export default async function OldIdeaPage({ params }: { params: Promise<{ org: string; project: string; number: string }> }) {
  const { org, project: slugParam, number } = await params;
  const { organisationId } = await requireProject(org, slugParam);
  const ref = parseIssueRef(number);
  if (ref.kind !== "number") notFound();
  const path = await issueNumberPath(organisationId, ref.number);
  if (!path) notFound();
  redirect(path);
}
