import type { Metadata } from "next";
import { LoadError } from "@/components/load-error";
import { requireUser } from "@/lib/auth-helpers";
import { logLoadFailure } from "@/lib/load-error";
import { requireOrgList, requireProject } from "@/lib/project-route";
import { listWorkspaceChecks, type WorkspaceCheckRow } from "@/lib/security-checks/entry";
import { IssuesList } from "../[project]/issues/_list/issues-list";
import { queryOf } from "../[project]/issues/_list/route-page";

export const metadata: Metadata = { title: "Security" };

type Props = {
  params: Promise<{ org: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * `/<org>/security`: where Security opens (#security-track). Like Your App and Marketing: the app's card, the scan box,
 * then the security work (the Overview's list on the security track, seen only by who may see security work,
 * #category-access), with your scans in a menu beside its tabs. The scans, findings and activity keep their pages
 * under `/security`.
 */
export default async function OrgSecurityPage({ params, searchParams }: Props) {
  const { org } = await params;
  const query = await searchParams;
  const resolved = await requireOrgList(org, `/${org}/security${queryOf(query)}`);
  const [context, user] = await Promise.all([requireProject(resolved.org, resolved.project), requireUser()]);
  let checks: WorkspaceCheckRow[];
  try {
    checks = await listWorkspaceChecks(context.organisationId, user.id);
  } catch (error) {
    return <LoadError title="Security could not be loaded" reference={logLoadFailure("[security home] scans failed", error)} />;
  }
  return (
    <IssuesList
      org={resolved.org}
      slug={resolved.project}
      everyProject
      status="your_work"
      returnTo={`/${org}/security${queryOf(query)}`}
      searchParams={Promise.resolve(query)}
      security={{ checks }}
    />
  );
}
