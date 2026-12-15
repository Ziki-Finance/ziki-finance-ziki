import type { Metadata } from "next";
import { MarketingHome } from "../marketing-home";

export const metadata: Metadata = { title: "Marketing assets" };

type Props = {
  params: Promise<{ org: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** `/<org>/marketing/assets`: every marketing asset, in place of the tasks (#marketing-assets). */
export default async function OrgMarketingAssetsPage({ params, searchParams }: Props) {
  const { org } = await params;
  // Called, not rendered, so its access check refuses the page itself.
  return MarketingHome({ org, query: await searchParams, assetsView: true });
}
