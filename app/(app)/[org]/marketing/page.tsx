import type { Metadata } from "next";
import { LoadError } from "@/components/load-error";
import type { MarketingAssets } from "@/components/marketing/home/model";
import { logLoadFailure } from "@/lib/load-error";
import { financeHref } from "@/lib/finance-paths";
import { marketingQuotaLow } from "@/lib/marketing/request-split";
import { prisma } from "@/lib/prisma";
import { requireOrgMarketing, requireProject } from "@/lib/project-route";
import { IssuesList } from "../[project]/issues/_list/issues-list";
import { queryOf } from "../[project]/issues/_list/route-page";
import { readMarketingAssets } from "./data";

export const metadata: Metadata = { title: "Marketing" };

type Props = {
  params: Promise<{ org: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * `/<org>/marketing`: where Marketing opens (#marketing-tasks, #org-marketing). Marketing belongs to the
 * organisation, not a project, and looks like Your App's Overview: the app's card, the marketing agent's chat box,
 * then the task list (the Overview's own list, on the marketing track), with the assets in a menu beside its tabs.
 * The agent works on the organisation's main project's site, and tasks filed from it go there.
 */
export default async function OrgMarketingPage({ params, searchParams }: Props) {
  const { org } = await params;
  const query = await searchParams;
  const resolved = await requireOrgMarketing(org, queryOf(query));
  const context = await requireProject(resolved.org, resolved.project);
  let project: { siteUrl: string | null; marketingUrl: string | null } | null;
  let assets: MarketingAssets;
  let quota: { low: boolean; plan: "free" | "paid" };
  try {
    [project, assets, quota] = await Promise.all([
      prisma.project.findUnique({ where: { id: context.project.id }, select: { siteUrl: true, marketingUrl: true } }),
      readMarketingAssets(context),
      // #llm-budget: whether today's LLM allowance still covers a request, to point to the plans before anyone types.
      marketingQuotaLow(context.organisationId),
    ]);
  } catch (error) {
    return <LoadError title="Marketing could not be loaded" reference={logLoadFailure("[marketing home] query failed", error)} />;
  }
  return (
    <IssuesList
      org={resolved.org}
      slug={resolved.project}
      everyProject
      status="your_work"
      returnTo={`/${org}/marketing${queryOf(query)}`}
      searchParams={Promise.resolve(query)}
      marketing={{ siteUrl: project?.marketingUrl ?? project?.siteUrl ?? null, assets, quota: { ...quota, upgradeHref: financeHref("plan") } }}
    />
  );
}
