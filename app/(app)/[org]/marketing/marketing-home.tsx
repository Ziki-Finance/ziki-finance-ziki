import { LoadError } from "@/components/load-error";
import type { MarketingAssets } from "@/components/marketing/home/model";
import { logLoadFailure } from "@/lib/load-error";
import { planHref } from "@/lib/plans";
import { marketingQuotaLow } from "@/lib/marketing/request-split";
import { prisma } from "@/lib/prisma";
import { requireOrgMarketing, requireProject } from "@/lib/project-route";
import { IssuesList } from "../[project]/issues/_list/issues-list";
import { queryOf } from "../[project]/issues/_list/route-page";
import { readMarketingAssets } from "./data";

/**
 * Marketing's home (#marketing-tasks, #org-marketing), at `/<org>/marketing`, or with every asset in place of the
 * tasks at `/<org>/marketing/assets` (#marketing-assets). Marketing belongs to the organisation, not a project, and
 * looks like Your App's Overview: the app's card, the marketing agent's chat box, then the task list (the Overview's
 * own list, on the marketing track). The agent works on the organisation's main project's site, and tasks filed from
 * it go there.
 */
export async function MarketingHome({ org, query, assetsView }: { org: string; query: Record<string, string | string[] | undefined>; assetsView: boolean }) {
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
      returnTo={`/${org}/marketing${assetsView ? "/assets" : ""}${queryOf(query)}`}
      searchParams={Promise.resolve(query)}
      marketing={{ siteUrl: project?.marketingUrl ?? project?.siteUrl ?? null, assets, assetsView, quota: { ...quota, upgradeHref: planHref(resolved.org) } }}
    />
  );
}
