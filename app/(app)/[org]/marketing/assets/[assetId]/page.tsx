import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AssetPage } from "@/components/marketing/home/asset-page";
import { LoadError } from "@/components/load-error";
import { financeHref } from "@/lib/finance-paths";
import { logLoadFailure } from "@/lib/load-error";
import { marketingQuotaLow } from "@/lib/marketing/request-split";
import { marketingAssetPath, projectRef } from "@/lib/project-paths";
import { requireOrgMarketing, requireProject } from "@/lib/project-route";
import { readMarketingAsset, type MarketingAssetPage } from "../../data";

export const metadata: Metadata = { title: "Marketing asset" };

/**
 * `/<org>/marketing/assets/<slug>`: one marketing asset (#marketing-assets) and all the work on it. A link by its id,
 * made before slugs (#asset-slugs), goes on to its slug.
 */
export default async function MarketingAssetRoute({ params }: { params: Promise<{ org: string; assetId: string }> }) {
  const { org: orgParam, assetId } = await params;
  const { org, project } = await requireOrgMarketing(orgParam, `/assets/${assetId}`);
  const context = await requireProject(org, project);
  let data: MarketingAssetPage | null;
  let quota: Awaited<ReturnType<typeof marketingQuotaLow>>;
  try {
    [data, quota] = await Promise.all([readMarketingAsset(context, assetId), marketingQuotaLow(context.organisationId)]);
  } catch (error) {
    return <LoadError title="This asset could not be loaded" reference={logLoadFailure("[marketing asset] query failed", error)} />;
  }
  if (!data) notFound();
  if (decodeURIComponent(assetId) !== data.asset.slug) redirect(marketingAssetPath(projectRef(org, project), data.asset.slug));
  return (
    <AssetPage
      slug={projectRef(org, project)}
      data={data}
      project={{ id: context.project.id, name: context.project.name }}
      quota={{ ...quota, upgradeHref: financeHref("plan") }}
    />
  );
}
